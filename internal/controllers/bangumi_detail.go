package controllers

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/logger"
	"github.com/HanamiSakiP/u-ani/internal/model"
	"github.com/HanamiSakiP/u-ani/internal/season"
	"github.com/HanamiSakiP/u-ani/internal/source"
)

var collectionSyncLocks sync.Map

func collectionSyncLock(subjectID int) *sync.Mutex {
	value, _ := collectionSyncLocks.LoadOrStore(subjectID, &sync.Mutex{})
	return value.(*sync.Mutex)
}

// SetBangumiCollection changes the user's Bangumi collection type for a
// subject and caches it locally. Types match Bangumi: 1 wish, 2 watched,
// 3 watching, 4 on hold, 5 dropped.
//
// The local cache is written first and is the source of truth for the Web UI.
// The remote update is then attempted with a short timeout so a slow mirror or
// a missing token can never make the status switch fail or hang.
func SetBangumiCollection(subjectID, collectionType int) error {
	if subjectID <= 0 {
		return fmt.Errorf("invalid Bangumi subject id %d", subjectID)
	}
	if collectionType < bgmtv.CollectionWish || collectionType > bgmtv.CollectionDropped {
		return fmt.Errorf("invalid collection type %d", collectionType)
	}
	if err := ensureDB(); err != nil {
		return err
	}
	if err := db.Conn.SaveBangumiCollection(subjectID, collectionType); err != nil {
		return err
	}
	token := strings.TrimSpace(config.Cfg.Bangumi.AccessToken)
	if token == "" {
		return nil
	}
	// Serialize remote updates per subject so rapid status switches cannot
	// arrive out of order at Bangumi. The local cache above is already final.
	lock := collectionSyncLock(subjectID)
	lock.Lock()
	defer lock.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 2200*time.Millisecond)
	defer cancel()
	if err := bgmtv.UpdateCollectionContext(ctx, subjectID, token, collectionType); err != nil {
		// Local state is already saved; report the remote failure in the log
		// instead of rejecting the user's action.
		logger.Warning("Bangumi collection sync failed for subject %d: %v", subjectID, err)
	}
	return nil
}

// AddLocalSubscription creates or reactivates a local subscription for a
// Bangumi subject without any network request. It keeps the collection switch
// responsive and makes the new entry appear immediately in 追番.
func AddLocalSubscription(name string, subjectID int, cover, updateDay, displayName string) (string, error) {
	if subjectID <= 0 {
		return "", fmt.Errorf("invalid Bangumi subject id %d", subjectID)
	}
	if err := ensureDB(); err != nil {
		return "", err
	}
	if existing, err := db.Conn.FindFollowedBySubjectID(subjectID); err == nil && existing.Followed.BangumiName != "" {
		return existing.Followed.BangumiName, nil
	}
	name = strings.TrimSpace(name)
	displayName = strings.TrimSpace(displayName)
	if name == "" {
		name = displayName
	}
	if name == "" {
		return "", fmt.Errorf("bangumi name is required")
	}
	localName := name
	var existingBangumi *db.Bangumi
	if value, err := db.Conn.GetBangumiByName(name); err == nil && value.Name != "" {
		existingBangumi = value
		localName = value.Name
	} else if matched := findSourceBangumi([]string{name, displayName}); matched != nil {
		existingBangumi = matched
		localName = matched.Name
	}
	if existingBangumi == nil {
		if strings.TrimSpace(updateDay) == "" {
			updateDay = "Unknown"
		}
		if err := source.SaveBangumi(model.WebsiteBangumi{
			ID:            "bgmtv:" + fmt.Sprint(subjectID),
			Name:          localName,
			Status:        db.BangumiStatusUpdating,
			UpdateDay:     updateDay,
			Cover:         cover,
			SubtitleGroup: []model.SubtitleGroup{},
		}); err != nil {
			return "", err
		}
	} else {
		if strings.TrimSpace(cover) != "" && existingBangumi.Cover == "" {
			_ = db.Conn.SetBangumiCover(localName, cover)
		}
		if strings.TrimSpace(updateDay) != "" && updateDay != "Unknown" && updateDay != existingBangumi.UpdateDay {
			// SaveBangumi preserves an existing name and subtitles; reuse its
			// row id so the source calendar keeps working.
			_ = source.SaveBangumi(model.WebsiteBangumi{
				ID:            existingBangumi.ID,
				Name:          localName,
				Status:        db.BangumiStatusUpdating,
				UpdateDay:     updateDay,
				Cover:         existingBangumi.Cover,
				SubtitleGroup: []model.SubtitleGroup{},
			})
		}
	}
	followed, err := db.Conn.GetFollowed(localName)
	if err != nil && err != db.ErrNotFound {
		return "", err
	}
	if followed == nil {
		followed = &db.Followed{
			BangumiName: localName,
			Episodes:    map[int]bool{},
			Status:      db.FollowedStatusFollowed,
			UpdatedTime: time.Now().Unix(),
			Season:      season.ParseSeason(localName),
			DisplayName: localName,
		}
	}
	if followed.Status == db.FollowedStatusDeleted {
		followed.Status = db.FollowedStatusFollowed
		followed.UpdatedTime = time.Now().Unix()
	}
	if followed.Episodes == nil {
		followed.Episodes = map[int]bool{}
	}
	if followed.Season == 0 {
		followed.Season = season.ParseSeason(localName)
	}
	if displayName != "" {
		followed.DisplayName = displayName
	} else if followed.DisplayName == "" {
		followed.DisplayName = localName
	}
	if err := db.Conn.SaveFollowed(followed); err != nil {
		return "", err
	}
	aliases := []string{localName}
	for _, value := range []string{name, displayName} {
		value = strings.TrimSpace(value)
		if value != "" {
			aliases = append(aliases, value)
		}
	}
	_ = db.Conn.SaveManualBangumi(&db.ManualBangumi{
		BangumiName: localName,
		Provider:    "bgmtv",
		ProviderID:  fmt.Sprint(subjectID),
		SearchNames: aliases,
		UpdatedTime: time.Now().Unix(),
	})
	_ = db.Conn.SaveBangumiLink(localName, subjectID)
	if value, err := db.Conn.GetBangumiCollection(subjectID); err != nil || value <= 0 {
		_ = db.Conn.SaveBangumiCollection(subjectID, bgmtv.CollectionWatching)
	}
	return localName, nil
}

// GetBangumiCollection returns the cached collection type, falling back to the
// Bangumi API when a token and username are configured.
func GetBangumiCollection(subjectID int) (int, bool, error) {
	if subjectID <= 0 {
		return 0, false, fmt.Errorf("invalid Bangumi subject id %d", subjectID)
	}
	if err := ensureDB(); err != nil {
		return 0, false, err
	}
	if value, err := db.Conn.GetBangumiCollection(subjectID); err == nil {
		return value, true, nil
	}
	token := strings.TrimSpace(config.Cfg.Bangumi.AccessToken)
	username := strings.TrimSpace(config.Cfg.Bangumi.Username)
	if token == "" || username == "" {
		return 0, false, nil
	}
	value, err := bgmtv.GetCollection(username, subjectID, token)
	if err != nil {
		return 0, false, nil
	}
	_ = db.Conn.SaveBangumiCollection(subjectID, value)
	return value, true, nil
}

// ClearBangumiCollection removes a subject from the user's Bangumi collection
// and clears the local cache. Missing tokens or unlinked subscriptions are
// treated as success because there is no remote state to change.
func ClearBangumiCollection(subjectID int) error {
	if subjectID <= 0 {
		return nil
	}
	if err := ensureDB(); err != nil {
		return err
	}
	value, cacheErr := db.Conn.GetBangumiCollection(subjectID)
	hadStatus := cacheErr == nil && value > 0
	// Keep a zero-value tombstone so a failed remote delete cannot resurrect
	// the cached status through the Bangumi API fallback.
	_ = db.Conn.SaveBangumiCollection(subjectID, 0)
	token := strings.TrimSpace(config.Cfg.Bangumi.AccessToken)
	if token == "" {
		if hadStatus {
			return fmt.Errorf("Bangumi Access Token is not configured; local collection cache was cleared")
		}
		return nil
	}
	return bgmtv.DeleteCollection(subjectID, token)
}

// ClearSubscriptionCollection finds the bgm.tv subject linked to a local
// subscription and clears its collection status. It returns the subject id so
// callers can report what happened.
func ClearSubscriptionCollection(name string) (int, error) {
	if err := ensureDB(); err != nil {
		return 0, err
	}
	subjectID, err := db.Conn.GetSubjectIDByBangumiName(name)
	if err != nil || subjectID <= 0 {
		return 0, nil
	}
	if err := ClearBangumiCollection(subjectID); err != nil {
		return subjectID, err
	}
	return subjectID, nil
}

// LinkBangumiSubject stores a manual subscription -> bgm.tv subject mapping.
func LinkBangumiSubject(name, value string) (int, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return 0, fmt.Errorf("bangumi name is required")
	}
	subjectID, err := bgmtv.ParseSubjectID(value)
	if err != nil {
		return 0, err
	}
	if err := ensureDB(); err != nil {
		return 0, err
	}
	if err := db.Conn.SaveBangumiLink(name, subjectID); err != nil {
		return 0, err
	}
	return subjectID, nil
}
