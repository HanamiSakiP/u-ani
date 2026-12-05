package danmaku

import "testing"

func TestMarshalAndParseCached(t *testing.T) {
	entries := []Entry{
		{Time: 2.5, Type: 1, Color: 16777215, Source: "abc", Message: "好耶"},
		{Time: 10, Type: 5, Color: 15138835, Source: "", Message: "前方高能"},
	}
	data, err := MarshalCached(entries, 17617)
	if err != nil {
		t.Fatal(err)
	}
	parsed, animeID, err := ParseCached(data)
	if err != nil {
		t.Fatal(err)
	}
	if animeID != 17617 || len(parsed) != 2 {
		t.Fatalf("parsed = %#v, animeID = %d", parsed, animeID)
	}
	if parsed[0].Message != "好耶" || parsed[0].Time != 2.5 || parsed[0].Type != 1 || parsed[0].Color != 16777215 {
		t.Fatalf("first entry = %#v", parsed[0])
	}
	if parsed[1].Message != "前方高能" || parsed[1].Type != 5 || parsed[1].Color != 15138835 {
		t.Fatalf("second entry = %#v", parsed[1])
	}
}

func TestParseCachedLegacyArray(t *testing.T) {
	entries, animeID, err := ParseCached([]byte(`[{"m":"legacy","p":"3,4,255,src"}]`))
	if err != nil {
		t.Fatal(err)
	}
	if animeID != 0 || len(entries) != 1 {
		t.Fatalf("entries = %#v, animeID = %d", entries, animeID)
	}
	if entries[0].Message != "legacy" || entries[0].Time != 3 || entries[0].Type != 4 || entries[0].Color != 255 {
		t.Fatalf("entry = %#v", entries[0])
	}
}
