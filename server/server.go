// Package server provides the HTTP server, WebSocket hub and REST API.
package server

import (
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gorilla/websocket"

	"aispulse/store"
)

//go:embed web
var webFS embed.FS

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin:     sameOrigin,
}

// sameOrigin allows WebSocket connections only from pages served by this
// server (or from extra origins listed in ALLOWED_ORIGINS, comma-separated).
// Requests without an Origin header (non-browser clients) are allowed.
func sameOrigin(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	if strings.EqualFold(u.Host, r.Host) {
		return true
	}
	for _, o := range strings.Split(os.Getenv("ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" && strings.EqualFold(o, origin) {
			return true
		}
	}
	return false
}

// cspBase is the Content-Security-Policy for the web UI. Scripts may only come
// from this server (no inline scripts); map tiles come from CARTO. Inline
// style attributes are still allowed because the UI and Leaflet use them.
const cspBase = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob: https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com; " +
	"font-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'"

// safeHost reports whether h is a plain host[:port] that can go into a header.
func safeHost(h string) bool {
	if h == "" || len(h) > 253 {
		return false
	}
	for _, c := range h {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '.' || c == '-' || c == ':') {
			return false
		}
	}
	return true
}

// securityHeaders adds browser security headers to every response.
func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		connect := "connect-src 'self'"
		if safeHost(r.Host) {
			connect += " wss://" + r.Host + " ws://" + r.Host
		}
		h.Set("Content-Security-Policy", cspBase+"; "+connect)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Strict-Transport-Security", "max-age=31536000")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
		next.ServeHTTP(w, r)
	})
}

// Server is the main HTTP server.
type Server struct {
	addr  string
	store *store.Store
	hub   *Hub
	mux   *http.ServeMux
}

// New creates a Server and registers all routes.
func New(addr string, st *store.Store, hub *Hub) *Server {
	s := &Server{addr: addr, store: st, hub: hub, mux: http.NewServeMux()}
	s.routes()
	return s
}

func (s *Server) routes() {
	s.mux.HandleFunc("/api/vessels/", s.routeVessel)
	s.mux.HandleFunc("/api/vessels", s.handleVessels)
	s.mux.HandleFunc("/api/stats", s.handleStats)
	s.mux.HandleFunc("/ws", s.handleWS)
	s.mux.HandleFunc("/config.js", handleConfigJS)

	web, err := fs.Sub(webFS, "web")
	if err != nil {
		log.Fatal(err)
	}
	s.mux.Handle("/", http.FileServer(http.FS(web)))
}

// routeVessel dispatches /api/vessels/{mmsi} vs /api/vessels
func (s *Server) routeVessel(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/api/vessels/" {
		s.handleVessels(w, r)
		return
	}
	s.handleVessel(w, r)
}

// handleWS upgrades the connection and registers it with the hub.
func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("[ws] upgrade error: %v", err)
		return
	}
	// Clients only send close/ping frames; cap message size so a client
	// cannot make the server buffer large payloads.
	conn.SetReadLimit(512)
	c := &client{conn: conn, send: make(chan []byte, 256)}
	s.hub.register(c)
	go c.writePump()

	// Read loop — keeps connection open and detects close
	for {
		if _, _, err := conn.ReadMessage(); err != nil {
			s.hub.unregister(c)
			return
		}
	}
}

// Start begins listening (blocking).
func (s *Server) Start() error {
	log.Printf("[server] listening on http://localhost%s", s.addr)
	srv := &http.Server{
		Addr:              s.addr,
		Handler:           securityHeaders(s.mux),
		ReadHeaderTimeout: 10 * time.Second, // slow-header (Slowloris) protection
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 16,
	}
	return srv.ListenAndServe()
}

// handleConfigJS exposes public client settings. CARTO_KEY is a browser-side
// basemap key (restrict it to your domains in the CARTO dashboard).
func handleConfigJS(w http.ResponseWriter, r *http.Request) {
	cfg, _ := json.Marshal(map[string]string{"cartoKey": os.Getenv("CARTO_KEY")})
	w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write([]byte("window.AIS_CONFIG=" + string(cfg) + ";\n"))
}
