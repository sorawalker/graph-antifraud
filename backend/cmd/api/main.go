package main

import (
	"log"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

func router() *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	return r
}

func main() {
	server := &http.Server{
		Addr:              ":8080",
		Handler:           router(),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Fatal(server.ListenAndServe())
}
