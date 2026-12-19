package store

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

type Vault struct {
	root   string
	cipher cipher.AEAD
}

func OpenVault(root, keyHex string) (*Vault, error) {
	if root == "" {
		return nil, errors.New("DATA_DIR must be set")
	}
	key, err := hex.DecodeString(keyHex)
	if err != nil || len(key) != 32 {
		return nil, errors.New("DATA_KEY must contain a 32-byte hexadecimal key")
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	for _, sub := range []string{"sources", "backups"} {
		if err := os.MkdirAll(filepath.Join(root, sub), 0700); err != nil {
			return nil, err
		}
	}
	return &Vault{root: root, cipher: aead}, nil
}

// The relative filename is authenticated so that two valid objects cannot be swapped.
func (v *Vault) Write(name string, plain []byte) error {
	if !filepath.IsLocal(name) {
		return os.ErrInvalid
	}
	tmp, err := os.CreateTemp(v.root, ".write-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tmp.Name()) }()
	_, err = tmp.Write(v.cipher.Seal(nil, nil, plain, []byte(name)))
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	path := filepath.Join(v.root, name)
	if err = os.Link(tmp.Name(), path); err != nil {
		return err
	}
	return syncDirectory(path)
}

// Persist the directory entry before committing its reference in PostgreSQL.
func syncDirectory(path string) error {
	dir, err := os.Open(filepath.Dir(path))
	if err != nil {
		return err
	}
	defer func() { _ = dir.Close() }()
	return dir.Sync()
}

func (v *Vault) Read(name string) ([]byte, error) {
	root, err := os.OpenRoot(v.root)
	if err != nil {
		return nil, err
	}
	defer func() { _ = root.Close() }()
	encoded, err := root.ReadFile(name)
	if err != nil {
		return nil, err
	}
	plain, err := v.cipher.Open(nil, nil, encoded, []byte(name))
	if err != nil {
		return nil, fmt.Errorf("file integrity check failed: %w", err)
	}
	return plain, nil
}

func (v *Vault) Remove(name string) error {
	if !filepath.IsLocal(name) {
		return os.ErrInvalid
	}
	path := filepath.Join(v.root, name)
	err := os.Remove(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return syncDirectory(path)
}

func (v *Vault) Backups() ([]os.DirEntry, error) {
	return os.ReadDir(filepath.Join(v.root, "backups"))
}
