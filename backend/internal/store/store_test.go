package store

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEncryptedSources(t *testing.T) {
	root := t.TempDir()
	v, err := OpenVault(root, strings.Repeat("12", 32))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := OpenVault(root, "deadbeef"); err == nil {
		t.Fatal("short key accepted")
	}
	a, b := "sources/a", "sources/b"
	raw := []byte("private bank transfer")
	for _, name := range []string{a, b} {
		if err := v.Write(name, raw); err != nil {
			t.Fatal(err)
		}
		read, err := v.Read(name)
		if err != nil || !bytes.Equal(read, raw) {
			t.Fatalf("round trip: %q, %v", read, err)
		}
	}
	if err := v.Write(a, []byte("replace")); err == nil {
		t.Fatal("immutable version overwritten")
	}
	if err := v.Write("../outside", raw); err == nil {
		t.Fatal("path traversal")
	}
	cipher, err := os.ReadFile(filepath.Join(root, a))
	if err != nil || bytes.Contains(cipher, raw) {
		t.Fatalf("plaintext or missing: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, b), cipher, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Read(b); err == nil {
		t.Fatal("wrong version accepted")
	}
	cipher[0] ^= 1
	if err := os.WriteFile(filepath.Join(root, a), cipher, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Read(a); err == nil {
		t.Fatal("damaged source accepted")
	}
	if err := v.Remove(a); err != nil {
		t.Fatal(err)
	}
	if err := v.Remove(a); err != nil {
		t.Fatal("repeated removal", err)
	}
}

func TestVaultRequiresExplicitDirectory(t *testing.T) {
	t.Chdir(t.TempDir())
	if _, err := OpenVault("", strings.Repeat("12", 32)); err == nil {
		t.Fatal("empty directory would place sources under current directory")
	}
}
