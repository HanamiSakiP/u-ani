package httpserver

import "testing"

func TestSafeRemoteImageURLRejectsInternalTargets(t *testing.T) {
	for _, raw := range []string{
		"http://127.0.0.1/a.png",
		"http://localhost/a.png",
		"http://10.0.0.1/a.png",
		"http://172.16.0.1/a.png",
		"http://192.168.1.1/a.png",
		"http://169.254.169.254/latest/meta-data/",
		"ftp://example.com/a.png",
		"file:///etc/passwd",
		"http://user:pass@example.com/a.png",
	} {
		if isSafeRemoteImageURL(raw, 0) {
			t.Fatalf("internal URL was accepted: %s", raw)
		}
	}
}

func TestSafeRemoteImageURLAcceptsPublicHTTP(t *testing.T) {
	for _, raw := range []string{
		"http://8.8.8.8/a.png",
		"https://1.1.1.1/a.jpg",
	} {
		if !isSafeRemoteImageURL(raw, 0) {
			t.Fatalf("public URL was rejected: %s", raw)
		}
	}
}
