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

type collectionSyncState struct {
	mu      sync.Mutex
	running bool
	pending bool
	target  string
	token   string
	typ     int
}

var collectionSyncStates sync.Map

// enqueueCollectionSync schedules a remote collection write without blocking
// the caller. Updates for the same subject are coalesced: if several status
// switches happen while a request is in flight, only the latest one is sent
// afterwards. This keeps rapid clicks from arriving out of order at Bangumi.
func enqueueCollectionSync(subjectID int, target, token string, collectionType int) {
	value, _ := collectionSyncStates.LoadOrStore(subjectID, &collectionSyncState{})
	state := value.(*collectionSyncState)
	state.mu.Lock()
	state.target = target
	state.token = token
	state.typ = collectionType
	state.pending = true
	if state.running {
		state.mu.Unlock()
		return
	}
	state.running = true
	state.mu.Unlock()

	go func() {
		for {
			state.mu.Lock()
			if !state.pending {
				state.running = false
				state.mu.Unlock()
				return
			}
			target, token, collectionType := state.target, state.token, state.typ
			state.pending = false
			state.mu.Unlock()

			ctx, cancel := context.WithTimeout(context.Background(), 2200*time.Millisecond)
			err := bgmtv.UpdateCollectionTargetContext(ctx, target, token, collectionType)
			cancel()
			if err != nil {
				// Local state is already saved; report the remote failure in the
				// log instead of rejecting the user's action.
				logger.Warning("Bangumi collection sync failed for subject %d: %v", subjectID, err)
			}
		}
	}()
}

// SetBangumiCollection changes the user's Bangumi collection type for a
// subject and caches it locally. Types match Bangumi: 1 wish, 2 watched,
// 3 watching, 4 on hold, 5 dropped.
//
// The local cache is written first and is the source of truth for the Web UI.
// The remote update is queued in the background with a short timeout so a slow
// mirror or a missing token can never make the status switch fail or hang.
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
	// Resolve the mirror/acceleration target now, on the request goroutine, so
	// the background worker never reads mutable global configuration.
	enqueueCollectionSync(subjectID, bgmtv.CollectionTarget(subjectID), token, collectionType)
	return nil
}

// AddLocalSubscription creates or reactivates a local subscription for a
// Bangumi subject without any network request. It keeps the collection switch
// responsive and makes the new entry appear immediately in 追番.
func AddLocalSubscription(name string, subjectID int, cover, updateDay, displayName string, aliases ...string) (string, error) {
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
	// 时间表/推荐里的封面在缓存后是 /covers/... 本地路径。数据库保存封面缓存
	// key（去掉 /covers/ 前缀）而不是本地 URL，追番列表才能通过
	// localCoverPath 重新解析到已缓存的封面文件。
	cover = downloadCoverField(cover)
	searchNames := uniqueNonEmptyNames(append([]string{name, displayName}, aliases...)...)
	if name == "" && len(searchNames) > 0 {
		name = searchNames[0]
	}
	if name == "" {
		return "", fmt.Errorf("bangumi name is required")
	}
	localName := name
	var existingBangumi *db.Bangumi
	manual := true
	if value, err := db.Conn.GetBangumiByName(name); err == nil && value.Name != "" {
		existingBangumi = value
		localName = value.Name
		manual = strings.HasPrefix(value.ID, "bgmtv:")
	} else if matched := findSourceBangumi(searchNames); matched != nil {
		existingBangumi = matched
		localName = matched.Name
		manual = strings.HasPrefix(matched.ID, "bgmtv:")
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
	if manual {
		aliases = uniqueNonEmptyNames(append(searchNames, localName)...)
		_ = db.Conn.SaveManualBangumi(&db.ManualBangumi{
			BangumiName: localName,
			Provider:    "bgmtv",
			ProviderID:  fmt.Sprint(subjectID),
			SearchNames: aliases,
			UpdatedTime: time.Now().Unix(),
		})
	}
	_ = db.Conn.SaveBangumiLink(localName, subjectID)
	if value, err := db.Conn.GetBangumiCollection(subjectID); err != nil || value <= 0 {
		_ = db.Conn.SaveBangumiCollection(subjectID, bgmtv.CollectionWatching)
	}
	return localName, nil
}

// uniqueNonEmptyNames trims and de-duplicates search names while preserving
// the caller's priority order. Empty aliases are ignored.
func uniqueNonEmptyNames(values ...string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		out = append(out, value)
	}
	return out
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
