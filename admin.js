'use strict';

const AUTH_KEY = 'movies.admin.password.hash.v1';
const SESSION_KEY = 'movies.admin.session.v1';
const CONFIG_URL = 'config.json';
let CONFIG = { adminPassword: '' };

async function loadConfig() {
	try {
		const res = await fetch(CONFIG_URL, { cache: 'no-store' });
		if (res.ok) {
			CONFIG = await res.json();
			if (typeof CONFIG.adminPassword !== 'string') CONFIG.adminPassword = '';
		}
	} catch {}
}

// Simple hash function for demo only
function hash(str) {
	let h = 2166136261 >>> 0;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0).toString(16);
}

const authOverlay = document.getElementById('authOverlay');
const authForm = document.getElementById('authForm');
const authPassword = document.getElementById('authPassword');
const authError = document.getElementById('authError');
const authHint = document.getElementById('authHint');
const logoutBtn = document.getElementById('logoutBtn');

function isLoggedIn() {
	return localStorage.getItem(SESSION_KEY) === 'true';
}

function showAuth() {
	authOverlay.classList.remove('hidden');
	authOverlay.setAttribute('aria-hidden', 'false');
	setTimeout(() => authPassword.focus(), 50);
}
function hideAuth() {
	authOverlay.classList.add('hidden');
	authOverlay.setAttribute('aria-hidden', 'true');
}

(async function bootstrap() {
	await loadConfig();
	if (!isLoggedIn()) {
		const hasPass = !!(CONFIG.adminPassword || localStorage.getItem(AUTH_KEY));
		authHint.textContent = CONFIG.adminPassword
			? 'أدخل كلمة المرور التي تم ضبطها للكل.'
			: (hasPass ? 'أدخل كلمة المرور للدخول.' : 'أول مرة؟ سيتم تعيين كلمة مرور جديدة.');
		showAuth();
	} else {
		hideAuth();
		initAdmin();
	}
})();

authForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const pass = authPassword.value;
	if (!pass) return;
	const savedHash = localStorage.getItem(AUTH_KEY);
	// If config adminPassword is set, validate against it only (cross-device)
	if (CONFIG.adminPassword) {
		if (pass === CONFIG.adminPassword) {
			localStorage.setItem(SESSION_KEY, 'true');
			hideAuth();
			initAdmin();
			return;
		}
		authError.style.display = 'block';
		return;
	}
	// Legacy local-only mode
	if (!savedHash) {
		localStorage.setItem(AUTH_KEY, hash(pass));
		localStorage.setItem(SESSION_KEY, 'true');
		hideAuth();
		initAdmin();
		return;
	}
	if (hash(pass) === savedHash) {
		localStorage.setItem(SESSION_KEY, 'true');
		hideAuth();
		initAdmin();
		return;
	}
	authError.style.display = 'block';
});

logoutBtn.addEventListener('click', () => {
	localStorage.removeItem(SESSION_KEY);
	location.href = 'index.html';
});

// Bring the movie app features for admin page (reuse app.js code via small include-style copy)
// For simplicity in this exercise, we copy functions from app.js with minimal changes where needed.

// Include app core
const STORAGE_KEY = 'movies.v1';
/** @typedef {{ id: string, title: string, poster: string, video?: any }} Movie */

const grid = document.getElementById('grid');
const form = document.getElementById('movieForm');
const titleInput = document.getElementById('title');
const posterUrlInput = document.getElementById('posterUrl');
const posterFileInput = document.getElementById('posterFile');
const exportBtn = document.getElementById('exportBtn');
const importInput = document.getElementById('importInput');
const clearAllBtn = document.getElementById('clearAllBtn');
const template = document.getElementById('cardTemplate');

const videoUrlInput = document.getElementById('videoUrl');
const videoFileInput = document.getElementById('videoFile');
const overlay = document.getElementById('playerOverlay');
const closeOverlayBtn = document.getElementById('closeOverlayBtn');
const playerArea = document.getElementById('playerArea');

let movies = [];

function initAdmin() {
	movies = loadMovies();
	renderAll();
	setupEvents();
}

function setupEvents() {
	form.addEventListener('submit', async (e) => {
		e.preventDefault();
		const title = titleInput.value.trim();
		if (!title) return;

		const posterFile = posterFileInput.files && posterFileInput.files[0];
		const posterUrl = posterUrlInput.value.trim();
		const videoFile = videoFileInput.files && videoFileInput.files[0];
		const videoUrl = videoUrlInput.value.trim();

		let poster = '';
		if (posterFile) poster = await fileToDataUrl(posterFile);
		else if (posterUrl) poster = posterUrl;
		else poster = placeholderPoster(title);

		/** @type {Movie} */
		const movie = { id: cryptoRandomId(), title, poster };
		if (videoFile) {
			const key = `video:${movie.id}`;
			await idbPut(key, videoFile);
			movie.video = { kind: 'idb', key, name: videoFile.name || 'video.mp4', type: videoFile.type || 'video/mp4' };
		} else if (videoUrl) {
			movie.video = detectVideoSource(videoUrl);
		}

		movies.push(movie);
		persist();
		renderAppend(movie);
		form.reset();
		titleInput.focus();
	});

	exportBtn.addEventListener('click', async () => {
		const exportData = JSON.stringify(movies, null, 2);
		const blob = new Blob([exportData], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
		a.href = url;
		a.download = `movies-${ts}.json`;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 0);
	});

	importInput.addEventListener('change', async () => {
		const file = importInput.files && importInput.files[0];
		if (!file) return;
		try {
			const text = await file.text();
			const data = JSON.parse(text);
			if (!Array.isArray(data)) throw new Error('BAD_FORMAT');
			movies = data.filter(Boolean).map(normalizeMovie).filter(Boolean);
			persist();
			renderAll();
		} catch (err) {
			alert('فشل الاستيراد.');
		} finally {
			importInput.value = '';
		}
	});

	clearAllBtn.addEventListener('click', async () => {
		if (!movies.length) return;
		if (confirm('حذف جميع الأفلام؟')) {
			await idbClearAll();
			movies = [];
			persist();
			renderAll();
		}
	});

	closeOverlayBtn.addEventListener('click', hideOverlay);
	overlay.addEventListener('click', (e) => {
		if (e.target === overlay || e.target.classList.contains('overlay-backdrop')) hideOverlay();
	});
}

function renderAll() {
	grid.innerHTML = '';
	movies.forEach(renderAppend);
}

function renderAppend(movie) {
	const node = template.content.firstElementChild.cloneNode(true);
	node.dataset.id = movie.id;
	const img = node.querySelector('img');
	const titleEl = node.querySelector('.title');
	img.src = movie.poster;
	img.alt = `ملصق: ${movie.title}`;
	titleEl.textContent = movie.title;
	node.querySelector('.delete').addEventListener('click', () => deleteMovie(movie.id));
	node.querySelector('.edit').addEventListener('click', () => editMovie(movie.id));
	node.querySelector('.play').addEventListener('click', () => playMovie(movie.id));
	setupDragAndDrop(node);
	grid.appendChild(node);
}

function setupDragAndDrop(card) {
	card.addEventListener('dragstart', (e) => {
		card.classList.add('dragging');
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('text/plain', card.dataset.id || '');
	});
	card.addEventListener('dragend', () => card.classList.remove('dragging'));
	grid.addEventListener('dragover', (e) => {
		e.preventDefault();
		const after = getDragAfterElement(grid, e.clientY);
		const dragging = document.querySelector('.movie-card.dragging');
		if (!dragging) return;
		if (after == null) grid.appendChild(dragging);
		else grid.insertBefore(dragging, after);
	});
	grid.addEventListener('drop', () => {
		const newOrder = Array.from(grid.querySelectorAll('.movie-card')).map(el => el.dataset.id);
		movies.sort((a, b) => newOrder.indexOf(a.id) - newOrder.indexOf(b.id));
		persist();
	});
}

function getDragAfterElement(container, y) {
	const cards = [...container.querySelectorAll('.movie-card:not(.dragging)')];
	return cards.reduce((closest, child) => {
		const box = child.getBoundingClientRect();
		const offset = y - box.top - box.height / 2;
		if (offset < 0 && offset > closest.offset) return { offset, element: child };
		else return closest;
	}, { offset: Number.NEGATIVE_INFINITY, element: null }).element;
}

function editMovie(id) {
	const movie = movies.find(m => m.id === id);
	if (!movie) return;
	const newTitle = prompt('تعديل اسم الفيلم:', movie.title);
	if (newTitle == null) return;
	movie.title = newTitle.trim() || movie.title;
	persist();
	const card = grid.querySelector(`.movie-card[data-id="${id}"]`);
	if (card) card.querySelector('.title').textContent = movie.title;
}

async function deleteMovie(id) {
	if (!confirm('حذف هذا الفيلم؟')) return;
	const movie = movies.find(m => m.id === id);
	if (movie && movie.video && movie.video.kind === 'idb' && movie.video.key) await idbDelete(movie.video.key);
	movies = movies.filter(m => m.id !== id);
	persist();
	const card = grid.querySelector(`.movie-card[data-id="${id}"]`);
	if (card) card.remove();
}

async function playMovie(id) {
	const movie = movies.find(m => m.id === id);
	if (!movie || !movie.video) { alert('لا يوجد فيديو'); return; }
	showOverlay();
	playerArea.innerHTML = '';
	if (movie.video.kind === 'youtube') {
		const iframe = document.createElement('iframe');
		iframe.src = `https://www.youtube.com/embed/${movie.video.id}?autoplay=1`;
		iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
		iframe.allowFullscreen = true;
		playerArea.appendChild(iframe);
		return;
	}
	let src = movie.video.url || '';
	if (movie.video.kind === 'idb' && movie.video.key) {
		const file = await idbGet(movie.video.key);
		src = file ? URL.createObjectURL(file) : src;
	}
	const video = document.createElement('video');
	video.controls = true; video.autoplay = true; video.src = src; playerArea.appendChild(video);
}

function showOverlay() { authOverlay.classList.add('hidden'); overlay.classList.remove('hidden'); overlay.setAttribute('aria-hidden', 'false'); }
function hideOverlay() { const vid = playerArea.querySelector('video'); if (vid && vid.src.startsWith('blob:')) URL.revokeObjectURL(vid.src); playerArea.innerHTML = ''; overlay.classList.add('hidden'); overlay.setAttribute('aria-hidden', 'true'); }

function loadMovies() { try { const raw = localStorage.getItem(STORAGE_KEY); if (!raw) return []; const arr = JSON.parse(raw); if (!Array.isArray(arr)) return []; return arr.map(normalizeMovie).filter(Boolean); } catch { return []; } }
function persist() { localStorage.setItem(STORAGE_KEY, JSON.stringify(movies)); }

function normalizeMovie(x) { if (!x || typeof x !== 'object') return null; const id = String(x.id || cryptoRandomId()); const title = String(x.title || '').trim(); if (!title) return null; const poster = typeof x.poster === 'string' && x.poster ? x.poster : placeholderPoster(title); const video = normalizeVideo(x.video, id); return { id, title, poster, ...(video ? { video } : {}) }; }
function normalizeVideo(video) { if (!video) return null; if (typeof video === 'string') return detectVideoSource(video); if (typeof video !== 'object') return null; if (video.kind === 'youtube' && video.id) return { kind: 'youtube', id: String(video.id) }; if (video.kind === 'url' && video.url) return { kind: 'url', url: String(video.url) }; if (video.kind === 'idb' && video.key) return { kind: 'idb', key: String(video.key), name: video.name || 'video', type: video.type || 'video/mp4' }; if (video.url) return detectVideoSource(String(video.url)); return null; }
function detectVideoSource(url) { const yt = parseYouTubeId(url); if (yt) return { kind: 'youtube', id: yt }; return { kind: 'url', url }; }
function parseYouTubeId(url) { try { const u = new URL(url); if (u.hostname.includes('youtube.com')) { const v = u.searchParams.get('v'); if (v) return v; } if (u.hostname === 'youtu.be') { const id = u.pathname.replace(/^\//, ''); if (id) return id; } } catch {} return null; }

const IDB_NAME = 'movies-db-v1'; const IDB_STORE = 'files';
function idbOpen() { return new Promise((resolve, reject) => { const req = indexedDB.open(IDB_NAME, 1); req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE); }; req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function idbPut(key, value) { const db = await idbOpen(); return new Promise((resolve, reject) => { const tx = db.transaction(IDB_STORE, 'readwrite'); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.objectStore(IDB_STORE).put(value, key); }); }
async function idbGet(key) { const db = await idbOpen(); return new Promise((resolve, reject) => { const tx = db.transaction(IDB_STORE, 'readonly'); tx.onerror = () => reject(tx.error); const req = tx.objectStore(IDB_STORE).get(key); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function idbDelete(key) { const db = await idbOpen(); return new Promise((resolve, reject) => { const tx = db.transaction(IDB_STORE, 'readwrite'); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.objectStore(IDB_STORE).delete(key); }); }
async function idbClearAll() { const db = await idbOpen(); return new Promise((resolve, reject) => { const tx = db.transaction(IDB_STORE, 'readwrite'); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.objectStore(IDB_STORE).clear(); }); }

function fileToDataUrl(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file); }); }
function placeholderPoster(text) { const initials = (text || '?').split(/\s+/).filter(Boolean).map(s => s[0]).slice(0, 3).join('').toUpperCase(); const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='800'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0%' stop-color='#0ea5e9'/><stop offset='100%' stop-color='#0891b2'/></linearGradient></defs><rect width='100%' height='100%' fill='url(#g)'/><text x='50%' y='52%' dominant-baseline='middle' text-anchor='middle' font-family='Segoe UI, Roboto, Arial' font-size='140' fill='white' opacity='.9'>${initials}</text></svg>`; return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg); }
function cryptoRandomId() { const bytes = (self.crypto || window.crypto).getRandomValues(new Uint8Array(8)); return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''); } 