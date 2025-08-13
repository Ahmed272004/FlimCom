'use strict';

const STORAGE_KEY = 'movies.v1';

const grid = document.getElementById('grid');
const template = document.getElementById('cardTemplate');
const searchInput = document.getElementById('searchInput');
const overlay = document.getElementById('playerOverlay');
const closeOverlayBtn = document.getElementById('closeOverlayBtn');
const playerArea = document.getElementById('playerArea');

let movies = [];

init();

function init() {
	movies = loadMovies();
	renderAll(movies);
	searchInput.addEventListener('input', onSearch);
	closeOverlayBtn.addEventListener('click', hideOverlay);
	overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.classList.contains('overlay-backdrop')) hideOverlay(); });
}

function onSearch() {
	const q = searchInput.value.trim().toLowerCase();
	if (!q) { renderAll(movies); return; }
	const filtered = movies.filter(m => m.title.toLowerCase().includes(q));
	renderAll(filtered);
}

function renderAll(list) {
	grid.innerHTML = '';
	list.forEach(m => {
		const node = template.content.firstElementChild.cloneNode(true);
		node.dataset.id = m.id;
		node.querySelector('img').src = m.poster;
		node.querySelector('img').alt = `ملصق: ${m.title}`;
		node.querySelector('.title').textContent = m.title;
		node.querySelector('.play').addEventListener('click', () => playMovie(m));
		grid.appendChild(node);
	});
}

async function playMovie(movie) {
	if (!movie.video) { alert('لا يوجد فيديو متاح.'); return; }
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

function showOverlay() { overlay.classList.remove('hidden'); overlay.setAttribute('aria-hidden', 'false'); }
function hideOverlay() { const vid = playerArea.querySelector('video'); if (vid && vid.src.startsWith('blob:')) URL.revokeObjectURL(vid.src); playerArea.innerHTML=''; overlay.classList.add('hidden'); overlay.setAttribute('aria-hidden','true'); }

function loadMovies() { try { const raw = localStorage.getItem(STORAGE_KEY); if (!raw) return []; const arr = JSON.parse(raw); if (!Array.isArray(arr)) return []; return arr.map(normalizeMovie).filter(Boolean); } catch { return []; } }
function normalizeMovie(x) { if (!x || typeof x !== 'object') return null; const id = String(x.id || ''); const title = String(x.title || '').trim(); if (!title) return null; const poster = typeof x.poster === 'string' && x.poster ? x.poster : ''; const video = normalizeVideo(x.video); return { id, title, poster, ...(video ? { video } : {}) }; }
function normalizeVideo(video) { if (!video) return null; if (typeof video === 'string') return detectVideoSource(video); if (typeof video !== 'object') return null; if (video.kind === 'youtube' && video.id) return { kind: 'youtube', id: String(video.id) }; if (video.kind === 'url' && video.url) return { kind: 'url', url: String(video.url) }; if (video.kind === 'idb' && video.key) return { kind: 'idb', key: String(video.key) }; if (video.url) return detectVideoSource(String(video.url)); return null; }
function detectVideoSource(url) { const yt = parseYouTubeId(url); if (yt) return { kind: 'youtube', id: yt }; return { kind: 'url', url }; }
function parseYouTubeId(url) { try { const u = new URL(url); if (u.hostname.includes('youtube.com')) { const v = u.searchParams.get('v'); if (v) return v; } if (u.hostname === 'youtu.be') { const id = u.pathname.replace(/^\//, ''); if (id) return id; } } catch {} return null; }

// IndexedDB (read-only use here)
const IDB_NAME = 'movies-db-v1'; const IDB_STORE = 'files';
function idbOpen() { return new Promise((resolve, reject) => { const req = indexedDB.open(IDB_NAME, 1); req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE); }; req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function idbGet(key) { const db = await idbOpen(); return new Promise((resolve, reject) => { const tx = db.transaction(IDB_STORE, 'readonly'); tx.onerror = () => reject(tx.error); const req = tx.objectStore(IDB_STORE).get(key); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); } 