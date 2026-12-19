package archive

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

func newVault(t *testing.T) (*store.Vault, string) {
	t.Helper()
	root := t.TempDir()
	vault, err := store.OpenVault(root, strings.Repeat("12", 32))
	if err != nil {
		t.Fatal(err)
	}
	return vault, root
}

func TestArchiveChainRoundTripAndDeletion(t *testing.T) {
	vault, _ := newVault(t)
	full := snapshot{
		"settings": {"1": json.RawMessage(`{"id":1,"value":10}`)},
		"sources":  {"old": json.RawMessage(`"YWJj"`)},
	}
	first, err := save(vault, "full", "", difference(nil, full), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	current := snapshot{
		"settings": {"1": json.RawMessage(`{"id":1,"value":11}`)},
		"sources":  {"new": json.RawMessage(`"ZGVm"`)},
	}
	second, err := save(vault, "incremental", first.ID, difference(full, current), first.CreatedAt.Add(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	if second.Changed != 2 || second.Deleted != 1 {
		t.Fatalf("unexpected incremental manifest: %+v", second)
	}
	got, err := load(context.Background(), vault, second.ID)
	if err != nil || !reflect.DeepEqual(got, current) {
		t.Fatalf("restored %v, want %v: %v", got, current, err)
	}
	history, err := List(vault)
	if err != nil || len(history) != 2 || history[0] != second || history[1] != first {
		t.Fatalf("history = %+v, err = %v", history, err)
	}
}

func TestArchiveRejectsCorruptParent(t *testing.T) {
	vault, root := newVault(t)
	first, err := save(vault, "full", "", difference(nil, nil), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	second, err := save(vault, "incremental", first.ID, difference(nil, nil), first.CreatedAt.Add(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, objectName(first.ID))
	file, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	file[len(file)/2] ^= 0x80
	if err := os.WriteFile(path, file, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := load(context.Background(), vault, second.ID); err == nil {
		t.Fatal("damaged parent was accepted")
	}
	healthy, err := save(vault, "full", "", difference(nil, nil), second.CreatedAt.Add(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	history, err := List(vault)
	if err != nil || len(history) != 3 || history[0] != healthy {
		t.Fatalf("history = %+v, err = %v", history, err)
	}
	for i, id := range []string{second.ID, first.ID} {
		entry, err := json.Marshal(history[i+1])
		if err != nil || history[i+1].ID != id || !strings.Contains(string(entry), `"error":`) {
			t.Fatalf("damaged chain entry = %s, err = %v", entry, err)
		}
	}
}

func TestArchiveRejectsInvalidPayloadChecksum(t *testing.T) {
	vault, _ := newVault(t)
	id := strings.Repeat("a", 26)
	payload := json.RawMessage(`{"changed":{},"deleted":{}}`)
	encoded, err := json.Marshal(archiveFile{Version: 1, Manifest: Manifest{
		ID: id, Kind: "full", CreatedAt: time.Now().UTC(), Bytes: int64(len(payload)), SHA256: digest([]byte("different")),
	}, Payload: payload})
	if err != nil {
		t.Fatal(err)
	}
	if err := vault.Write(objectName(id), encoded); err != nil {
		t.Fatal(err)
	}
	if _, _, err := read(vault, id); err == nil {
		t.Fatal("archive with an incorrect SHA-256 was accepted")
	}
}
