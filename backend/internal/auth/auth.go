package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

const (
	adminRole       = "admin"
	analystRole     = "analyst"
	auditorRole     = "auditor"
	adminLogin      = "admin"
	sessionCookie   = "antifraud_session"
	sessionSeconds  = 24 * 60 * 60
	userContextKey  = "auth.user"
	invalidLogin    = "Неверный логин или пароль"
	unauthenticated = "Требуется вход в систему"
	forbidden       = "Недостаточно прав"
	// Valid bcrypt hash used to equalize the cost of checking unknown logins.
	dummyPasswordHash = "$2a$10$XajjQvNhvvRt5GSeFk1xFeyqRrsxkhBkUiQeg0dt.wU1qD4aFDcga"
)

type User struct {
	ID    string `json:"id"`
	Login string `json:"login"`
	Role  string `json:"role"`
}

type handlers struct {
	db *pgxpool.Pool
}

func Register(api *gin.RouterGroup, db *pgxpool.Pool) {
	h := handlers{db: db}
	routes := api.Group("", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
	})
	routes.POST("/register", h.register)
	routes.POST("/login", h.login)
	routes.POST("/logout", h.logout)
	routes.GET("/me", Require(db), func(c *gin.Context) {
		c.JSON(http.StatusOK, Current(c))
	})
	routes.GET("/users", Require(db, adminRole), h.users)
	routes.PATCH("/users/:id", Require(db, adminRole), h.changeRole)
}

func Require(db *pgxpool.Pool, roles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		hash := sessionHash(c)
		if hash == nil {
			fail(c, http.StatusUnauthorized, unauthenticated)
			return
		}
		var user User
		err := db.QueryRow(c.Request.Context(), `
			SELECT u.id::text, u.login, u.role
			FROM sessions s JOIN users u ON u.id = s.user_id
			WHERE s.token_hash = $1 AND s.expires_at > now()
		`, hash).Scan(&user.ID, &user.Login, &user.Role)
		if errors.Is(err, pgx.ErrNoRows) {
			fail(c, http.StatusUnauthorized, unauthenticated)
			return
		}
		if err != nil {
			internalError(c, err)
			return
		}
		if len(roles) > 0 && !slices.Contains(roles, user.Role) {
			fail(c, http.StatusForbidden, forbidden)
			return
		}
		c.Set(userContextKey, user)
		c.Next()
	}
}

func Current(c *gin.Context) User {
	value, _ := c.Get(userContextKey)
	user, _ := value.(User)
	return user
}

func Bootstrap(ctx context.Context, db *pgxpool.Pool, password string) error {
	return pgx.BeginTxFunc(ctx, db, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		if err := lockUsers(ctx, tx); err != nil {
			return err
		}
		var exists bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE role = 'admin')").Scan(&exists); err != nil || exists {
			return err
		}
		if len(password) < 8 || len(password) > 72 {
			return errors.New("при первом запуске задайте пароль администратора длиной от 8 до 72 байт")
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			WITH created AS (
				INSERT INTO users (login, password_hash, role) VALUES ($1, $2, 'admin') RETURNING id
			)
			INSERT INTO audit (user_id, action, detail) SELECT id, 'bootstrap', '' FROM created
		`, adminLogin, string(hash))
		return err
	})
}

type credentials struct {
	Login    string `json:"login"`
	Password string `json:"password"`
}

func (h handlers) register(c *gin.Context) {
	input, ok := readCredentials(c)
	if !ok {
		return
	}
	if input.Login == adminLogin {
		fail(c, http.StatusBadRequest, "Этот логин зарезервирован для администратора")
		return
	}
	if len(input.Password) < 8 {
		fail(c, http.StatusBadRequest, "Пароль должен содержать не менее 8 байт")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
	if err != nil {
		internalError(c, err)
		return
	}
	ctx := c.Request.Context()
	var user User
	token := newSessionToken()
	err = pgx.BeginFunc(ctx, h.db, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			INSERT INTO users (login, password_hash, role) VALUES ($1, $2, $3)
			RETURNING id::text, login, role
		`, input.Login, string(hash), analystRole).Scan(&user.ID, &user.Login, &user.Role); err != nil {
			return err
		}
		return startSession(ctx, tx, user.ID, token, "register", sessionHash(c))
	})
	var dbErr *pgconn.PgError
	if errors.As(err, &dbErr) && dbErr.ConstraintName == "users_login_key" {
		fail(c, http.StatusConflict, "Этот логин уже занят")
		return
	}
	if err != nil {
		internalError(c, err)
		return
	}
	setSessionCookie(c.Writer, c.Request, token, sessionSeconds)
	c.JSON(http.StatusCreated, user)
}

func (h handlers) login(c *gin.Context) {
	input, ok := readCredentials(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	var user User
	passwordHash := dummyPasswordHash
	err := h.db.QueryRow(ctx, "SELECT id::text, login, role, password_hash FROM users WHERE login = $1", input.Login).
		Scan(&user.ID, &user.Login, &user.Role, &passwordHash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		internalError(c, err)
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(input.Password)) != nil || err != nil {
		fail(c, http.StatusUnauthorized, invalidLogin)
		return
	}
	token := newSessionToken()
	if err := pgx.BeginFunc(ctx, h.db, func(tx pgx.Tx) error {
		return startSession(ctx, tx, user.ID, token, "login", sessionHash(c))
	}); err != nil {
		internalError(c, err)
		return
	}
	setSessionCookie(c.Writer, c.Request, token, sessionSeconds)
	c.JSON(http.StatusOK, user)
}

func (h handlers) logout(c *gin.Context) {
	if hash := sessionHash(c); hash != nil {
		_, err := h.db.Exec(c.Request.Context(), `
			WITH ended AS (
				DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id
			)
			INSERT INTO audit (user_id, action, detail) SELECT user_id, 'logout', '' FROM ended
		`, hash)
		if err != nil {
			internalError(c, err)
			return
		}
	}
	setSessionCookie(c.Writer, c.Request, "", -1)
	c.Status(http.StatusNoContent)
}

func (h handlers) users(c *gin.Context) {
	rows, err := h.db.Query(c.Request.Context(), "SELECT id::text, login, role FROM users ORDER BY login")
	if err != nil {
		internalError(c, err)
		return
	}
	users, err := pgx.CollectRows(rows, pgx.RowToStructByPos[User])
	if err != nil {
		internalError(c, err)
		return
	}
	c.JSON(http.StatusOK, users)
}

var (
	errActorIsNotAdmin = errors.New("текущий пользователь не администратор")
	errLastAdmin       = errors.New("нельзя изменить роль последнего администратора")
)

func (h handlers) changeRole(c *gin.Context) {
	var id pgtype.UUID
	if err := id.Scan(c.Param("id")); err != nil || !id.Valid {
		fail(c, http.StatusBadRequest, "Некорректный идентификатор пользователя")
		return
	}
	var input struct {
		Role string `json:"role"`
	}
	if !readJSON(c, &input) {
		return
	}
	if input.Role != adminRole && input.Role != analystRole && input.Role != auditorRole {
		fail(c, http.StatusBadRequest, "Неизвестная роль")
		return
	}
	ctx := c.Request.Context()
	actor := Current(c)
	var user User
	err := pgx.BeginTxFunc(ctx, h.db, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		if err := lockUsers(ctx, tx); err != nil {
			return err
		}
		var isAdmin bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE id = $1::text::uuid AND role = 'admin')",
			actor.ID).Scan(&isAdmin); err != nil {
			return err
		}
		if !isAdmin {
			return errActorIsNotAdmin
		}
		if err := tx.QueryRow(ctx, "SELECT id::text, login, role FROM users WHERE id = $1", id).
			Scan(&user.ID, &user.Login, &user.Role); err != nil {
			return err
		}
		if user.Role == input.Role {
			return nil
		}
		if user.Role == adminRole {
			var others bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE role = 'admin' AND id <> $1)", id).
				Scan(&others); err != nil {
				return err
			}
			if !others {
				return errLastAdmin
			}
		}
		if _, err := tx.Exec(ctx, "UPDATE users SET role = $1 WHERE id = $2", input.Role, id); err != nil {
			return err
		}
		detail := fmt.Sprintf("%s: %s → %s", user.ID, user.Role, input.Role)
		if _, err := tx.Exec(ctx, "INSERT INTO audit (user_id, action, detail) VALUES ($1::text::uuid, 'role_change', $2)",
			actor.ID, detail); err != nil {
			return err
		}
		user.Role = input.Role
		return nil
	})
	switch {
	case errors.Is(err, errActorIsNotAdmin):
		fail(c, http.StatusForbidden, forbidden)
	case errors.Is(err, errLastAdmin):
		fail(c, http.StatusConflict, "Нельзя изменить роль последнего администратора")
	case errors.Is(err, pgx.ErrNoRows):
		fail(c, http.StatusNotFound, "Пользователь не найден")
	case err != nil:
		internalError(c, err)
	default:
		c.JSON(http.StatusOK, user)
	}
}

// Serialize role changes and bootstrap, including when there are no admin rows.
func lockUsers(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
	return err
}

func startSession(ctx context.Context, tx pgx.Tx, userID, token, action string, previousHash []byte) error {
	hash := sha256.Sum256([]byte(token))
	_, err := tx.Exec(ctx, `
		WITH replaced AS (
			DELETE FROM sessions WHERE token_hash = $5
		), started AS (
			INSERT INTO sessions (token_hash, user_id, expires_at)
			VALUES ($1, $2::text::uuid, now() + make_interval(secs => $3))
			RETURNING user_id
		)
		INSERT INTO audit (user_id, action, detail) SELECT user_id, $4, '' FROM started
	`, hash[:], userID, float64(sessionSeconds), action, previousHash)
	return err
}

func newSessionToken() string {
	var token [32]byte
	rand.Read(token[:])
	return base64.RawURLEncoding.EncodeToString(token[:])
}

func sessionHash(c *gin.Context) []byte {
	token, err := c.Request.Cookie(sessionCookie)
	if err != nil || len(token.Value) != base64.RawURLEncoding.EncodedLen(32) {
		return nil
	}
	hash := sha256.Sum256([]byte(token.Value))
	return hash[:]
}

func setSessionCookie(w http.ResponseWriter, req *http.Request, token string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/api",
		MaxAge:   maxAge,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   req.TLS != nil,
	})
}

func readCredentials(c *gin.Context) (credentials, bool) {
	var input credentials
	if !readJSON(c, &input) {
		return credentials{}, false
	}
	input.Login = strings.TrimSpace(input.Login)
	if len(input.Login) == 0 || len(input.Login) > 64 || strings.ContainsRune(input.Login, 0) {
		fail(c, http.StatusBadRequest, "Введите логин длиной до 64 байт")
		return credentials{}, false
	}
	if len(input.Password) == 0 || len(input.Password) > 72 {
		fail(c, http.StatusBadRequest, "Введите пароль длиной до 72 байт")
		return credentials{}, false
	}
	return input, true
}

func readJSON(c *gin.Context, target any) bool {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
	if err := c.ShouldBindJSON(target); err != nil {
		fail(c, http.StatusBadRequest, "Некорректные данные запроса")
		return false
	}
	return true
}

func fail(c *gin.Context, status int, message string) {
	c.AbortWithStatusJSON(status, gin.H{"error": message})
}

func internalError(c *gin.Context, err error) {
	_ = c.Error(err)
	fail(c, http.StatusInternalServerError, "Внутренняя ошибка сервера")
}
