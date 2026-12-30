/* =========================================================
   app.js — логика MOGGflow: плейлист, плеер, мини-окошко с переворотом,
   правка названия/автора, текст песни на странице проигрывания
   ========================================================= */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  // ---------- Короткие ссылки на DOM ----------
  var themeToggle = $('themeToggle');
  var themeIconMoon = $('themeIconMoon');
  var themeIconSun = $('themeIconSun');

  var mainScreen = $('mainScreen');
  var playerScreen = $('playerScreen');

  var audioInput = $('audioInput');
  var audioHint = $('audioHint');
  var songCard = $('songCard');
  var queueList = $('queueList');
  var loadLyricsBtn = $('loadLyricsBtn');
  var lyricsInput = $('lyricsInput');
  var lyricsTextarea = $('lyricsTextarea');
  var lyricsFileName = $('lyricsFileName');
  var lyricsTargetHint = $('lyricsTargetHint');
  var startBtn = $('startBtn');
  var startHint = $('startHint');
  var tipsBlock = $('tipsBlock');
  var cleanBtn = $('cleanBtn');
  var cleanResult = $('cleanResult');

  var exitBtn = $('exitBtn');
  var controlBar = $('controlBar');
  var editMetaBtn = $('editMetaBtn');
  var metaForm = $('metaForm');
  var metaTitle = $('metaTitle');
  var metaArtist = $('metaArtist');
  var metaCancelBtn = $('metaCancelBtn');

  var flipCard = $('flipCard');
  var flipFront = $('flipFront');
  var flipBack = $('flipBack');
  var flipVideo = $('flipVideo');
  var cover = $('cover');
  var flipTitle = $('flipTitle');
  var flipArtist = $('flipArtist');

  var progressWrap = $('progressWrap');
  var progressFill = $('progressFill');
  var progressThumb = $('progressThumb');
  var currentTimeEl = $('currentTime');
  var durationEl = $('duration');

  var prevBtn = $('prevBtn');
  var backBtn = $('backBtn');
  var playBtn = $('playBtn');
  var playIcon = $('playIcon');
  var pauseIcon = $('pauseIcon');
  var forwardBtn = $('forwardBtn');
  var nextBtn = $('nextBtn');
  var volume = $('volume');
  var speed = $('speed');
  var visualizer = $('visualizer');
  var visCtx = visualizer.getContext('2d');

  var playlistEl = $('playlist');
  var playlistCount = $('playlistCount');
  var songText = $('songText');
  var textScroll = $('textScroll');

  var toastEl = document.createElement('div');
  toastEl.className = 'toast';
  toastEl.hidden = true;
  document.body.appendChild(toastEl);

  var L = window.MoggLyrics;

  // Видео для мини-окошка (переворот каждые 10 секунд, по кругу)
  var FLIP_VIDEOS = ['assets/videos/1.mp4', 'assets/videos/2.mp4', 'assets/videos/3.mp4', 'assets/videos/4.mp4'];
  var FLIP_INTERVAL = 10000; // 10 секунд на сторону

  // ---------- Состояние приложения ----------
  var state = {
    tracks: [],              // [{ id, file, url, title, artist, text, cover, duration }]
    currentIndex: -1,
    selectedIndex: -1,       // трек, чей текст сейчас редактируется на главном экране
    draftText: '',           // черновик текста, пока треки ещё не загружены
    vol: { target: 0.8, current: 0.8 },
    fadingOut: false,        // сейчас идёт плавное затухание перед переходом
    fadeOutStarted: false,
    flip: { showing: false, videoIndex: 0, timer: null },
    reducedMotion: false,
    audioCtx: null,
    analyser: null,
    freqData: null,
    dragging: false,
    vizA: 'rgba(255,255,255,0.35)',
    vizB: '#ffffff'
  };

  // HTMLAudioElement
  var audio = new Audio();
  audio.preload = 'metadata';

  // ---------- localStorage-хелперы ----------
  function lsGet(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v === null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  // Простой хэш строки
  function hashStr(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  // =========================================================
  //  TOAST
  // =========================================================
  var toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('show');
      setTimeout(function () { toastEl.hidden = true; }, 250);
    }, ms || 2200);
  }

  // =========================================================
  //  ТЕМА («Чёрная» / «Белая»)
  // =========================================================
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    themeIconMoon.style.display = theme === 'dark' ? '' : 'none';
    themeIconSun.style.display = theme === 'light' ? '' : 'none';
    themeToggle.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    try {
      var cs = getComputedStyle(document.documentElement);
      state.vizA = cs.getPropertyValue('--viz-a').trim() || 'rgba(255,255,255,0.35)';
      state.vizB = cs.getPropertyValue('--viz-b').trim() || '#ffffff';
    } catch (e) {}
    lsSet('moggflow.theme', theme);
  }
  themeToggle.addEventListener('click', function () {
    var cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyTheme(cur);
    // обложка-заглушка подстраивается под тему
    if (!playerScreen.hidden) updateNowPlaying();
    toast(cur === 'light' ? 'Белая тема' : 'Чёрная тема');
  });

  // =========================================================
  //  ID3-ТЕГИ (название, автор, обложка) — мини-парсер
  // =========================================================
  function readSlice(file, start, end) {
    var blob = file.slice(start, end);
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsArrayBuffer(blob);
    });
  }

  function synchsafe(dv, pos) {
    return ((dv.getUint8(pos) & 0x7f) << 21) |
           ((dv.getUint8(pos + 1) & 0x7f) << 14) |
           ((dv.getUint8(pos + 2) & 0x7f) << 7) |
           (dv.getUint8(pos + 3) & 0x7f);
  }

  function decodeTextFrame(bytes, start, size) {
    if (size <= 1) return '';
    var enc = bytes[start];
    var data = bytes.subarray(start + 1, start + size);
    var label = enc === 0 ? 'windows-1251' : enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : 'utf-8';
    var text = '';
    try { text = new TextDecoder(label).decode(data); }
    catch (e) { for (var i = 0; i < data.length; i++) text += String.fromCharCode(data[i]); }
    return text.replace(/\u0000+$/g, '').replace(/\u0000/g, ' ').trim();
  }

  function decodeImageFrame(bytes, start, size, ver) {
    var p = start;
    var end = start + size;
    var enc = bytes[p++];
    var mime = '';
    if (ver === 2) {
      var fmt = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2]);
      mime = /png/i.test(fmt) ? 'image/png' : 'image/jpeg';
      p += 3;
    } else {
      var mimeStart = p;
      while (p < end && bytes[p] !== 0) p++;
      for (var k = mimeStart; k < p; k++) mime += String.fromCharCode(bytes[k]);
      p++;
      if (!mime) mime = 'image/jpeg';
    }
    p++; // тип картинки
    if (enc === 1 || enc === 2) {
      while (p + 1 < end && !(bytes[p] === 0 && bytes[p + 1] === 0)) p += 2;
      p += 2;
    } else {
      while (p < end && bytes[p] !== 0) p++;
      p += 1;
    }
    if (p >= end) return null;
    var imgBytes = bytes.subarray(p, end);
    if (imgBytes[0] === 0xFF && imgBytes[1] === 0xD8) mime = 'image/jpeg';
    else if (imgBytes[0] === 0x89 && imgBytes[1] === 0x50) mime = 'image/png';
    try { return URL.createObjectURL(new Blob([imgBytes], { type: mime })); }
    catch (e) { return null; }
  }

  function handleId3Frame(id, bytes, fstart, fsize, ver, result) {
    var fig = id.toUpperCase();
    if (fig === 'TIT2' || fig === 'TT2') {
      var t = decodeTextFrame(bytes, fstart, fsize);
      if (t) result.title = t;
    } else if (fig === 'TPE1' || fig === 'TP1') {
      var a = decodeTextFrame(bytes, fstart, fsize);
      if (a) result.artist = a;
    } else if (fig === 'APIC' || fig === 'PIC') {
      if (!result.cover) {
        var c = decodeImageFrame(bytes, fstart, fsize, ver);
        if (c) result.cover = c;
      }
    }
  }

  function parseId3(file) {
    var result = { title: null, artist: null, cover: null };
    return readSlice(file, 0, Math.min(file.size, 512 * 1024)).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var dv = new DataView(buf);
      if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        var ver = bytes[3];
        var flags = bytes[5];
        var size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
        var pos = 10;
        if (flags & 0x40) {
          if (ver === 4) pos += synchsafe(dv, pos);
          else pos += 4 + dv.getUint32(pos);
        }
        var end = Math.min(10 + size, bytes.length);
        var guard = 0;
        while (pos + 6 <= end && guard++ < 200) {
          if (bytes[pos] === 0) break;
          var id, fsize, fstart;
          if (ver === 2) {
            id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2]);
            fsize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
            fstart = pos + 6;
          } else {
            id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
            fsize = ver === 4 ? synchsafe(dv, pos + 4) : dv.getUint32(pos + 4);
            fstart = pos + 10;
          }
          if (fsize <= 0 || fstart + fsize > bytes.length) break;
          handleId3Frame(id, bytes, fstart, fsize, ver, result);
          pos = fstart + fsize;
        }
      }
      // Fallback: ID3v1 в конце файла
      if ((!result.title || !result.artist) && file.size > 128) {
        return readSlice(file, file.size - 128, file.size).then(function (tailBuf) {
          var b = new Uint8Array(tailBuf);
          if (b[0] === 0x54 && b[1] === 0x41 && b[2] === 0x47) {
            var v1Title = '', v1Artist = '';
            try { v1Title = new TextDecoder('windows-1251').decode(b.subarray(3, 33)).replace(/\u0000[\s\S]*$/, '').trim(); } catch (e) {}
            try { v1Artist = new TextDecoder('windows-1251').decode(b.subarray(33, 63)).replace(/\u0000[\s\S]*$/, '').trim(); } catch (e) {}
            if (!result.title && v1Title) result.title = v1Title;
            if (!result.artist && v1Artist) result.artist = v1Artist;
          }
          return result;
        });
      }
      return result;
    }).catch(function () { return result; });
  }

  // =========================================================
  //  ТРЕКИ: добавление, очередь, названия/авторы
  // =========================================================
  function baseNameOf(file) { return file.name.replace(/\.[^.]+$/, ''); }
  function trackIdOf(file) { return hashStr(file.name + '|' + file.size + '|' + (file.lastModified || 0)); }

  // Правки названия/автора и текст трека храним в localStorage по id трека
  function loadTrackMeta(id) {
    var raw = lsGet('moggflow.meta.' + id, null);
    if (!raw) return null;
    try { var m = JSON.parse(raw); return m && typeof m === 'object' ? m : null; } catch (e) { return null; }
  }
  function saveTrackMeta(track) {
    lsSet('moggflow.meta.' + track.id, JSON.stringify({ title: track.title || '', artist: track.artist || '', text: track.text || '' }));
    dbPutMeta({ id: track.id, title: track.title || '', artist: track.artist || '', text: track.text || '' });
  }
  var metaTimers = {};
  function saveTrackMetaDebounced(track) {
    clearTimeout(metaTimers[track.id]);
    metaTimers[track.id] = setTimeout(function () { saveTrackMeta(track); }, 350);
  }

  // =========================================================
  //  СОХРАНЕНИЕ ЗАГРУЖЕННОГО (IndexedDB): аудио + названия/авторы/тексты
  //  При следующем открытии страницы всё восстанавливается само.
  // =========================================================
  var DB_NAME = 'moggflow-db';
  var DB_TRACKS = 'tracks';
  var DB_META = 'meta';
  var dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexedDB')); return; }
      var req;
      try { req = window.indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_TRACKS)) db.createObjectStore(DB_TRACKS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DB_META)) db.createObjectStore(DB_META, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function dbTx(storeName, mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = db.transaction(storeName, mode);
          var store = tx.objectStore(storeName);
          var req = fn(store);
          tx.oncomplete = function () { resolve(req && 'result' in req ? req.result : true); };
          tx.onerror = function () { reject(tx.error); };
          tx.onabort = function () { reject(tx.error); };
        } catch (e) { reject(e); }
      });
    });
  }

  function dbPutTrack(record) {
    return dbTx(DB_TRACKS, 'readwrite', function (s) { return s.put(record); }).catch(function () {});
  }
  function dbPutMeta(record) {
    return dbTx(DB_META, 'readwrite', function (s) { return s.put(record); }).catch(function () {});
  }
  function dbDeleteTrack(id) {
    return Promise.all([
      dbTx(DB_TRACKS, 'readwrite', function (s) { return s.delete(id); }).catch(function () {}),
      dbTx(DB_META, 'readwrite', function (s) { return s.delete(id); }).catch(function () {})
    ]);
  }
  function dbGetAll(storeName) {
    return dbTx(storeName, 'readonly', function (s) { return s.getAll(); }).catch(function () { return []; });
  }

  // Сохранить трек (аудиофайл) в базу
  function saveTrackToDb(track) {
    if (!track || !track.file) return;
    dbPutTrack({
      id: track.id,
      name: track.file.name,
      type: track.file.type || 'audio/mpeg',
      lastModified: track.file.lastModified || 0,
      blob: track.file,
      addedAt: track.addedAt || Date.now()
    });
  }

  // Восстановление сохранённых треков при открытии страницы
  function restoreSavedTracks() {
    return Promise.all([dbGetAll(DB_TRACKS), dbGetAll(DB_META)]).then(function (res) {
      var recs = res[0] || [];
      var metas = res[1] || [];
      if (!recs.length) return;

      var metaById = {};
      for (var m = 0; m < metas.length; m++) metaById[metas[m].id] = metas[m];
      recs.sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });

      var restored = 0;
      for (var i = 0; i < recs.length; i++) {
        var rec = recs[i];
        if (!rec || !rec.blob) continue;
        var exists = false;
        for (var k = 0; k < state.tracks.length; k++) if (state.tracks[k].id === rec.id) { exists = true; break; }
        if (exists) continue;
        var file;
        try {
          file = new File([rec.blob], rec.name || 'track', { type: rec.type || 'audio/mpeg', lastModified: rec.lastModified || 0 });
        } catch (e) {
          // старые браузеры без конструктора File
          file = rec.blob;
          try { file.name = rec.name || 'track'; } catch (e2) {}
        }
        var meta = metaById[rec.id] || loadTrackMeta(rec.id) || {};
        var track = {
          id: rec.id,
          file: file,
          url: URL.createObjectURL(rec.blob),
          title: (meta.title !== undefined && meta.title !== null && meta.title !== '') ? meta.title : baseNameOf(file),
          artist: meta.artist || '',
          text: meta.text || '',
          cover: null,
          duration: null,
          addedAt: rec.addedAt || 0
        };
        state.tracks.push(track);
        restored++;
        // ID3-теги (название/автор/обложка) — если пользователь ничего не менял
        (function (tr) {
          parseId3(tr.file).then(function (tags) {
            if (!tags) return;
            var base = baseNameOf(tr.file);
            if (tags.cover) tr.cover = tags.cover;
            if (!meta.title && tags.title && (tr.title === base || !tr.title)) tr.title = tags.title;
            if (!meta.artist && tags.artist && !tr.artist) tr.artist = tags.artist;
            if (!queueList.contains(document.activeElement)) renderQueue();
            if (!playerScreen.hidden) {
              renderPlaylist();
              if (currentTrack() === tr) updateNowPlaying();
            }
          });
        })(track);
      }

      if (restored) {
        if (state.selectedIndex < 0 || state.selectedIndex >= state.tracks.length) state.selectedIndex = 0;
        renderQueue();
        syncTextareaFromSelection();
        toast('Восстановлено треков: ' + restored, 2500);
      }
    }).catch(function () {});
  }

  // Отображаемое название трека (если поле пустое — имя файла)
  function displayTitle(tr) {
    if (!tr) return '';
    return (tr.title && tr.title.trim()) || baseNameOf(tr.file);
  }

  function isAudioFile(f) {
    if (!f) return false;
    if (f.type && f.type.indexOf('audio') === 0) return true;
    return /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus|weba|webm)$/i.test(f.name || '');
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    var added = 0;
    var firstAdded = -1;
    var hadTracks = state.tracks.length > 0;
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (!isAudioFile(file)) continue;
      var id = trackIdOf(file);
      var dup = false;
      for (var j = 0; j < state.tracks.length; j++) if (state.tracks[j].id === id) { dup = true; break; }
      if (dup) continue;

      var stored = loadTrackMeta(id);
      var track = {
        id: id,
        file: file,
        url: URL.createObjectURL(file),
        title: (stored && stored.title) || baseNameOf(file),
        artist: (stored && stored.artist) || '',
        text: (stored && stored.text) || '',
        cover: null,
        duration: null,
        addedAt: Date.now()
      };
      state.tracks.push(track);
      if (firstAdded === -1) firstAdded = state.tracks.length - 1;
      added++;
      // сохраняем трек в IndexedDB — при следующем открытии он восстановится
      saveTrackToDb(track);

      // Читаем ID3-теги (название, автор, обложка)
      (function (tr, hasStored) {
        parseId3(tr.file).then(function (tags) {
          if (!tags) return;
          var base = baseNameOf(tr.file);
          if (!hasStored) {
            // не затираем то, что пользователь уже успел ввести вручную
            if (tags.title && (tr.title === base || !tr.title)) tr.title = tags.title;
            if (tags.artist && !tr.artist) tr.artist = tags.artist;
          }
          if (tags.cover) tr.cover = tags.cover;
          // обновляем интерфейс, если трек уже где-то показан
          if (!queueList.contains(document.activeElement)) renderQueue();
          if (!playerScreen.hidden) {
            renderPlaylist();
            if (currentTrack() === tr) updateNowPlaying();
          }
          updateLyricsTargetHint();
        });
      })(track, !!stored);
    }

    if (added) {
      // Если до этого треков не было, а текст уже был набран — отдаём его первому треку
      if (!hadTracks && state.draftText.trim() && firstAdded !== -1 && !state.tracks[firstAdded].text.trim()) {
        state.tracks[firstAdded].text = state.draftText;
        saveTrackMeta(state.tracks[firstAdded]);
        state.draftText = '';
        lsSet('moggflow.draft', '');
      }
      state.selectedIndex = firstAdded;
      toast(added === 1 ? 'Трек добавлен' : 'Добавлено треков: ' + added);
    }
    renderQueue();
    syncTextareaFromSelection();
  }

  function removeQueuedTrack(index) {
    var tr = state.tracks[index];
    if (!tr) return;
    if (index === state.currentIndex) { audio.pause(); audio.removeAttribute('src'); state.currentIndex = -1; }
    try { URL.revokeObjectURL(tr.url); } catch (e) {}
    dbDeleteTrack(tr.id);   // удаляем и из сохранённого хранилища
    state.tracks.splice(index, 1);
    if (state.currentIndex > index) state.currentIndex--;
    if (state.selectedIndex === index) state.selectedIndex = Math.min(index, state.tracks.length - 1);
    else if (state.selectedIndex > index) state.selectedIndex--;
    if (!state.tracks.length) state.selectedIndex = -1;
    renderQueue();
    syncTextareaFromSelection();
  }

  // Трек, чей текст редактируется на главном экране
  function getSelectedTrack() {
    return state.tracks[state.selectedIndex] || null;
  }

  function selectTrack(index) {
    if (index < 0 || index >= state.tracks.length) return;
    if (state.selectedIndex === index) return;
    state.selectedIndex = index;
    var items = queueList.children;
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('selected', i === index);
    syncTextareaFromSelection();
  }

  // Показать в поле «Текст песни» текст выбранного трека (или черновик, если треков нет)
  function syncTextareaFromSelection() {
    var tr = getSelectedTrack();
    lyricsTextarea.value = tr ? (tr.text || '') : (state.draftText || '');
    updateLyricsTargetHint();
    updateStartState();
  }

  function updateLyricsTargetHint() {
    var tr = getSelectedTrack();
    if (tr) {
      var has = !!(tr.text && tr.text.trim());
      lyricsTargetHint.textContent = 'Для трека: «' + displayTitle(tr) + '»' + (has ? '' : ' — добавьте текст');
    } else {
      lyricsTargetHint.textContent = '.txt или вставьте текст ниже';
    }
  }

  // Текст из поля ввода: выбранному треку или в черновик
  function applyTextareaValue() {
    var tr = getSelectedTrack();
    if (tr) {
      tr.text = lyricsTextarea.value;
      saveTrackMetaDebounced(tr);
    } else {
      state.draftText = lyricsTextarea.value;
      saveDraftDebounced();
    }
    updateLyricsTargetHint();
    updateStartState();
  }

  // Список выбранных треков на главном экране: название и автор правятся прямо здесь
  function renderQueue() {
    queueList.innerHTML = '';
    if (!state.tracks.length) {
      queueList.hidden = true;
      audioHint.textContent = 'MP3, WAV, OGG, M4A… можно сразу несколько';
      return;
    }
    queueList.hidden = false;
    audioHint.textContent = 'Загружено треков: ' + state.tracks.length + ' — можно добавить ещё';
    for (var i = 0; i < state.tracks.length; i++) {
      (function (i) {
        var tr = state.tracks[i];
        var li = document.createElement('li');
        li.className = 'queue-item' + (i === state.selectedIndex ? ' selected' : '');
        li.dataset.index = String(i);

        var num = document.createElement('span');
        num.className = 'q-num';
        num.textContent = String(i + 1);

        var fields = document.createElement('div');
        fields.className = 'q-fields';

        var title = document.createElement('input');
        title.type = 'text';
        title.className = 'q-input q-title';
        title.value = tr.title || '';
        title.placeholder = baseNameOf(tr.file);
        title.maxLength = 120;
        title.setAttribute('aria-label', 'Название трека ' + (i + 1));
        title.addEventListener('input', function () {
          tr.title = title.value;
          saveTrackMetaDebounced(tr);
          updateLyricsTargetHint();
          updateStartState();
        });

        var artist = document.createElement('input');
        artist.type = 'text';
        artist.className = 'q-input q-artist';
        artist.value = tr.artist || '';
        artist.placeholder = 'Автор';
        artist.maxLength = 120;
        artist.setAttribute('aria-label', 'Автор трека ' + (i + 1));
        artist.addEventListener('input', function () {
          tr.artist = artist.value;
          saveTrackMetaDebounced(tr);
        });

        fields.appendChild(title);
        fields.appendChild(artist);

        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'q-del';
        del.title = 'Убрать трек';
        del.setAttribute('aria-label', 'Убрать трек «' + displayTitle(tr) + '»');
        del.textContent = '✕';
        del.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          removeQueuedTrack(i);
        });

        li.appendChild(num);
        li.appendChild(fields);
        li.appendChild(del);
        li.addEventListener('click', function () { selectTrack(i); });
        queueList.appendChild(li);
      })(i);
    }
  }

  // Текущий трек
  function currentTrack() {
    return state.tracks[state.currentIndex] || null;
  }

  // ---------- Главный экран: текст, подсказка, старт ----------
  function updateStartState() {
    if (!state.tracks.length) {
      startBtn.disabled = true;
      var hasDraft = lyricsTextarea.value.trim().length > 0;
      startHint.textContent = hasDraft ? 'Осталось загрузить песню' : 'Сначала загрузите песню и текст';
      return;
    }
    // текст обязателен для каждого трека
    var missing = -1;
    for (var i = 0; i < state.tracks.length; i++) {
      if (!state.tracks[i].text || !state.tracks[i].text.trim()) { missing = i; break; }
    }
    if (missing !== -1) {
      startBtn.disabled = true;
      startHint.textContent = 'Добавьте текст для трека «' + displayTitle(state.tracks[missing]) + '» — он обязателен';
    } else {
      startBtn.disabled = false;
      startHint.textContent = 'Всё готово — нажмите «Начать проигрывание»';
    }
  }

  var draftTimer = null;
  function saveDraftDebounced() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () { lsSet('moggflow.draft', state.draftText || ''); }, 400);
  }

  function handleLyricsFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      if (text.indexOf('\uFFFD') !== -1) {
        // файл не в UTF-8 — пробуем windows-1251
        var r2 = new FileReader();
        r2.onload = function () {
          lyricsTextarea.value = String(r2.result || '');
          finishLyricsFile(file);
        };
        try { r2.readAsText(file, 'windows-1251'); } catch (e) { lyricsTextarea.value = text; finishLyricsFile(file); }
      } else {
        lyricsTextarea.value = text;
        finishLyricsFile(file);
      }
    };
    reader.onerror = function () { toast('Не удалось прочитать файл'); };
    reader.readAsText(file, 'utf-8');
  }
  function finishLyricsFile(file) {
    lyricsFileName.textContent = '✓ ' + file.name;
    lyricsFileName.hidden = false;
    cleanResult.hidden = true;
    // текст из файла применяем к выбранному треку (или в черновик)
    applyTextareaValue();
  }

  audioInput.addEventListener('change', function () {
    addFiles(audioInput.files);
    audioInput.value = '';
  });

  // Перетаскивание файлов на карточку песни
  songCard.addEventListener('dragover', function (e) { e.preventDefault(); songCard.classList.add('drag-over'); });
  songCard.addEventListener('dragleave', function () { songCard.classList.remove('drag-over'); });
  songCard.addEventListener('drop', function (e) {
    e.preventDefault();
    songCard.classList.remove('drag-over');
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });

  loadLyricsBtn.addEventListener('click', function () { lyricsInput.click(); });
  lyricsInput.addEventListener('change', function () {
    var f = lyricsInput.files && lyricsInput.files[0];
    if (f) handleLyricsFile(f);
    lyricsInput.value = '';
  });

  lyricsTextarea.addEventListener('input', function () {
    applyTextareaValue();
  });

  // ---------- Очистка от служебных строк + undo ----------
  var cleanUndoText = null;
  cleanBtn.addEventListener('click', function () {
    var before = lyricsTextarea.value;
    cleanResult.hidden = false;
    cleanResult.innerHTML = '';
    if (!before.trim()) {
      var p0 = document.createElement('div');
      p0.textContent = 'Сначала вставьте текст песни — очищать пока нечего.';
      cleanResult.appendChild(p0);
      return;
    }
    var res = L.cleanService(before);
    if (!res.removed.length) {
      var p1 = document.createElement('div');
      p1.textContent = 'Служебных строк не найдено — текст уже чистый';
      cleanResult.appendChild(p1);
      cleanUndoText = null;
      return;
    }
    cleanUndoText = before;
    lyricsTextarea.value = res.text;
    applyTextareaValue();

    var head = document.createElement('div');
    head.textContent = 'Удалено строк: ' + res.removed.length + '. Осталось строк: ' + res.keptCount + '.';
    cleanResult.appendChild(head);

    var ul = document.createElement('ul');
    ul.className = 'clean-removed';
    var shown = res.removed.slice(0, 10);
    for (var i = 0; i < shown.length; i++) {
      var li = document.createElement('li');
      li.textContent = shown[i].length > 60 ? shown[i].slice(0, 60) + '…' : shown[i];
      ul.appendChild(li);
    }
    if (res.removed.length > shown.length) {
      var more = document.createElement('li');
      more.textContent = '…и ещё ' + (res.removed.length - shown.length);
      ul.appendChild(more);
    }
    cleanResult.appendChild(ul);

    var undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-small';
    undoBtn.textContent = '↩ Отменить';
    undoBtn.addEventListener('click', function () {
      lyricsTextarea.value = cleanUndoText;
      cleanUndoText = null;
      cleanResult.hidden = true;
      applyTextareaValue();
      toast('Очистка отменена');
    });
    cleanResult.appendChild(undoBtn);
  });

  // =========================================================
  //  ТЕКСТ ПЕСНИ НА СТРАНИЦЕ ПРОИГРЫВАНИЯ
  // =========================================================
  function renderSongText(text) {
    songText.innerHTML = '';
    var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t) {
        var gap = document.createElement('div');
        gap.className = 'text-gap';
        songText.appendChild(gap);
      } else {
        var p = document.createElement('p');
        p.className = 'text-line';
        p.textContent = t;
        songText.appendChild(p);
      }
    }
    textScroll.scrollTop = 0;
    // новый текст — начинаем автопрокрутку с начала
    stopTextAuto();
    if (!playerScreen.hidden) startTextAuto();
  }

  // ---------- Автопрокрутка текста: одна строка за 3,5 секунды ----------
  var TEXT_LINE_MS = 3500;                       // столько времени занимает пролистывание одной строки
  var textAuto = { timer: null, last: 0, pos: 0, resumeTimer: null };

  // Высота одной строки текста в пикселях (по текущим стилям)
  function textLineHeight() {
    var cs = getComputedStyle(songText);
    var lh = parseFloat(cs.lineHeight);
    if (!isFinite(lh) || lh <= 0) lh = (parseFloat(cs.fontSize) || 20) * 1.62;
    return lh;
  }

  function stopTextAuto() {
    if (textAuto.timer) { clearInterval(textAuto.timer); textAuto.timer = null; }
  }

  function startTextAuto() {
    stopTextAuto();
    textAuto.pos = textScroll.scrollTop;         // продолжаем от текущей видимой позиции
    textAuto.last = performance.now();
    textAuto.timer = setInterval(textAutoTick, 33);
  }

  function textAutoTick() {
    // листаем только пока трек играет и экран проигрывания открыт
    if (playerScreen.hidden || audio.paused || audio.ended) {
      textAuto.last = performance.now();
      return;
    }
    var el = textScroll;
    var max = el.scrollHeight - el.clientHeight;
    if (max <= 4) { stopTextAuto(); return; }
    // если пользователь прокрутил вручную — подхватываем его позицию
    if (Math.abs(el.scrollTop - textAuto.pos) > 1.5) textAuto.pos = el.scrollTop;
    if (textAuto.pos >= max - 0.5) {
      textAuto.pos = max;
      el.scrollTop = max;
      stopTextAuto();
      return;
    }
    var now = performance.now();
    var dt = Math.min(now - textAuto.last, 200);   // защита от больших скачков (фоновая вкладка)
    textAuto.last = now;
    // копим позицию в дробных пикселях (scrollTop округляется движком и иначе «убегает» вперёд)
    textAuto.pos = Math.min(max, textAuto.pos + textLineHeight() * (dt / TEXT_LINE_MS));
    el.scrollTop = textAuto.pos;
  }

  // Ручная прокрутка пользователем: на 5 секунд оставляем текст в покое, потом продолжаем сами
  function pauseAutoByUser() {
    stopTextAuto();
    clearTimeout(textAuto.resumeTimer);
    textAuto.resumeTimer = setTimeout(function () {
      if (!playerScreen.hidden && !audio.paused) startTextAuto();
    }, 5000);
  }
  textScroll.addEventListener('wheel', pauseAutoByUser, { passive: true });
  textScroll.addEventListener('touchstart', pauseAutoByUser, { passive: true });

  // =========================================================
  //  ПЕРЕХОД МЕЖДУ ЭКРАНАМИ И ЗАПУСК
  // =========================================================
  startBtn.addEventListener('click', startPlayback);

  function startPlayback() {
    if (!state.tracks.length) { toast('Сначала загрузите песню'); return; }
    // текст обязателен для каждого трека
    var missing = -1;
    for (var i = 0; i < state.tracks.length; i++) {
      if (!state.tracks[i].text || !state.tracks[i].text.trim()) { missing = i; break; }
    }
    if (missing !== -1) {
      toast('Добавьте текст для трека «' + displayTitle(state.tracks[missing]) + '»');
      selectTrack(missing);
      lyricsTextarea.focus();
      return;
    }
    showScreen('player');
    renderPlaylist();
    loadTrack(0, true);
    startFlipTimer();
  }

  function showScreen(name) {
    if (name === 'player') {
      mainScreen.hidden = true;
      playerScreen.hidden = false;
      controlBar.hidden = false;
      window.scrollTo(0, 0);
    } else {
      playerScreen.hidden = true;
      mainScreen.hidden = false;
      controlBar.hidden = true;
      audio.pause();
      updatePlayIcon();
      stopFlipTimer();
      resetFlipFront();
      stopTextAuto();
      clearTimeout(textAuto.resumeTimer);
      closeMetaForm();
      clearFade();
      state.fadingOut = false;
      state.fadeOutStarted = false;
      state.vol.current = state.vol.target;
      audio.volume = state.vol.target;
    }
  }

  exitBtn.addEventListener('click', function () {
    showScreen('main');
    updateStartState();
  });

  // =========================================================
  //  ПЛЕЙЛИСТ И ПЕРЕКЛЮЧЕНИЕ ТРЕКОВ
  // =========================================================
  function renderPlaylist() {
    playlistEl.innerHTML = '';
    playlistCount.textContent = state.tracks.length + ' ' + plural(state.tracks.length, 'трек', 'трека', 'треков');
    for (var i = 0; i < state.tracks.length; i++) {
      (function (i) {
        var tr = state.tracks[i];
        var li = document.createElement('li');
        li.className = 'playlist-item' + (i === state.currentIndex ? ' active' : '');
        li.dataset.index = String(i);

        var num = document.createElement('span');
        num.className = 'pl-num';
        num.textContent = i === state.currentIndex ? '▶' : String(i + 1);

        var txt = document.createElement('span');
        txt.className = 'pl-text';
        var title = document.createElement('span');
        title.className = 'pl-title';
        title.textContent = displayTitle(tr);
        var artist = document.createElement('span');
        artist.className = 'pl-artist';
        artist.textContent = tr.artist || 'Автор не указан';
        txt.appendChild(title);
        txt.appendChild(artist);

        li.appendChild(num);
        li.appendChild(txt);

        li.addEventListener('click', function () { switchTo(i); });
        playlistEl.appendChild(li);
      })(i);
    }
  }

  function plural(n, one, few, many) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
    return many;
  }

  // Плавно переключаемся на трек: если играет — короткое затухание, затем новый трек
  function switchTo(index) {
    if (playerScreen.hidden || !state.tracks.length) return;
    var n = state.tracks.length;
    index = ((index % n) + n) % n;
    if (index === state.currentIndex && audio.src) {
      // тот же трек — просто перезапускаем с начала
      audio.currentTime = 0;
      ensureAudioContext();
      audio.play().catch(function () {});
      return;
    }
    var playing = !audio.paused && !audio.ended && audio.readyState > 0;
    if (playing) {
      state.fadingOut = true;
      fadeTo(0, 320, function () { loadTrack(index, true); });
    } else {
      loadTrack(index, true);
    }
  }

  // Загрузка трека в аудиоэлемент
  function loadTrack(index, autoplay) {
    if (!state.tracks.length) return;
    var n = state.tracks.length;
    index = ((index % n) + n) % n;
    state.currentIndex = index;
    var track = state.tracks[index];

    clearFade();
    state.fadingOut = false;
    state.fadeOutStarted = false;
    state.vol.current = autoplay ? 0 : state.vol.target;
    audio.volume = Math.max(0, Math.min(1, state.vol.current));

    audio.src = track.url;
    audio.load();
    audio.playbackRate = parseFloat(speed.value) || 1;

    // мини-окошко снова повёрнуто к зрителю названием трека
    resetFlipFront();
    restartFlipTimer();

    updateNowPlaying();
    renderPlaylist();
    scrollPlaylistToActive();
    // на странице проигрывания — текст именно этого трека
    renderSongText(track.text || '');

    if (autoplay) {
      ensureAudioContext();
      var p = audio.play();
      if (p && p.then) {
        p.then(function () {
          if (state.currentIndex === index) fadeIn();
        }).catch(function () { /* автозапуск может быть заблокирован — пользователь нажмёт play */ });
      }
    }
  }

  function scrollPlaylistToActive() {
    var active = playlistEl.querySelector('.playlist-item.active');
    if (active && active.scrollIntoView) {
      try { active.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  }

  // «Сейчас играет»: мини-окошко (лицо), заголовок вкладки, форма правки
  function updateNowPlaying() {
    var track = currentTrack();
    if (!track) return;
    var title = displayTitle(track);
    var artist = track.artist || 'Автор не указан';

    flipTitle.textContent = title;
    flipArtist.textContent = artist;

    // аватарка: обложка из тегов или буква на чёрно-белом градиенте
    cover.innerHTML = '';
    if (track.cover) {
      var img = document.createElement('img');
      img.src = track.cover;
      img.alt = 'Обложка трека';
      cover.appendChild(img);
    } else {
      var letter = document.createElement('span');
      letter.className = 'cover-letter';
      letter.id = 'coverLetter';
      letter.textContent = (title.trim().charAt(0) || '♪').toUpperCase();
      cover.appendChild(letter);
      var h = parseInt(hashStr(title), 36) % 14;
      var dark = 'linear-gradient(135deg, hsl(0,0%,' + (24 + h) + '%) 0%, hsl(0,0%,10%) 58%, #000 100%)';
      var light = 'linear-gradient(135deg, hsl(0,0%,' + (92 - h) + '%) 0%, #d9d9d9 55%, #b3b3b3 100%)';
      cover.style.background = document.documentElement.getAttribute('data-theme') === 'light' ? light : dark;
    }

    if (!metaForm.hidden) {
      metaTitle.value = track.title || '';
      metaArtist.value = track.artist || '';
    }

    document.title = 'MOGGflow — ' + title + (track.artist ? ' — ' + track.artist : '');
  }

  // =========================================================
  //  ПРАВКА НАЗВАНИЯ И АВТОРА
  // =========================================================
  function openMetaForm() {
    var track = currentTrack();
    if (!track) return;
    metaTitle.value = track.title || '';
    metaArtist.value = track.artist || '';
    metaForm.hidden = false;
    editMetaBtn.setAttribute('aria-expanded', 'true');
    metaTitle.focus();
    metaTitle.select();
  }
  function closeMetaForm() {
    metaForm.hidden = true;
    editMetaBtn.setAttribute('aria-expanded', 'false');
  }
  editMetaBtn.addEventListener('click', function () {
    if (metaForm.hidden) openMetaForm(); else closeMetaForm();
  });
  metaCancelBtn.addEventListener('click', closeMetaForm);
  metaForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var track = currentTrack();
    if (!track) return;
    var newTitle = metaTitle.value.trim();
    var newArtist = metaArtist.value.trim();
    track.title = newTitle;
    track.artist = newArtist;
    saveTrackMeta(track);
    closeMetaForm();
    updateNowPlaying();
    renderPlaylist();
    renderQueue();
    toast('Название и автор сохранены');
  });
  metaForm.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); closeMetaForm(); }
  });

  // =========================================================
  //  ПЛАВНЫЙ ПЕРЕХОД МЕЖДУ ТРЕКАМИ (затухание / нарастание)
  // =========================================================
  var fadeTimer = null;
  function clearFade() {
    if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; }
  }
  function fadeTo(target, ms, done) {
    clearFade();
    var from = state.vol.current;
    var t0 = performance.now();
    audio.volume = Math.max(0, Math.min(1, from));
    fadeTimer = setInterval(function () {
      var k = Math.min(1, (performance.now() - t0) / ms);
      state.vol.current = from + (target - from) * k;
      audio.volume = Math.max(0, Math.min(1, state.vol.current));
      if (k >= 1) {
        clearFade();
        if (done) done();
      }
    }, 40);
  }
  function fadeIn() {
    state.vol.current = 0;
    audio.volume = 0;
    state.fadingOut = false;
    fadeTo(state.vol.target, 1200);
  }
  // Затухание в конце трека (за ~2.4 с до конца)
  function startFadeOut() {
    if (state.fadeOutStarted) return;
    state.fadeOutStarted = true;
    state.fadingOut = true;
    fadeTo(0, 2400);
  }

  // Трек закончился — плавно переходим к следующему (очередь идёт по кругу)
  audio.addEventListener('ended', function () {
    if (playerScreen.hidden || !state.tracks.length) { updatePlayIcon(); return; }
    var next = (state.currentIndex + 1) % state.tracks.length;
    loadTrack(next, true);
  });

  // Если пользователь перемотал назад из-под затухания — возвращаем громкость
  audio.addEventListener('seeked', function () {
    if (state.fadingOut && state.fadeOutStarted) {
      var dur = isFinite(audio.duration) ? audio.duration : 0;
      if (dur > 0 && dur - audio.currentTime > 2.6) {
        clearFade();
        state.fadingOut = false;
        state.fadeOutStarted = false;
        state.vol.current = state.vol.target;
        audio.volume = state.vol.target;
      }
    }
    updatePlaybackUI();
  });

  // =========================================================
  //  МИНИ-ОКОШКО: ПЕРЕВОРОТ КАЖДЫЕ 10 СЕКУНД (название ↔ видео)
  // =========================================================
  function startFlipTimer() {
    stopFlipTimer();
    state.flip.timer = setInterval(flipTick, FLIP_INTERVAL);
  }
  function stopFlipTimer() {
    if (state.flip.timer) { clearInterval(state.flip.timer); state.flip.timer = null; }
  }
  function restartFlipTimer() {
    if (!playerScreen.hidden) startFlipTimer();
  }

  // Запуск видео в мини-окошке: если источник новый, дожидаемся canplay
  // (иначе Chromium отклоняет play() с AbortError), затем играем.
  // currentTime перед play() не трогаем: после preload-загрузки сброс позиции
  // в Chromium тоже приводит к AbortError — а новое видео и так стартует с нуля.
  function startFlipVideo(src) {
    flipVideo.muted = true;
    var start = function () {
      var retry = function () {
        if (!state.flip.showing) return;
        var p2 = flipVideo.play();
        if (p2 && p2.catch) p2.catch(function () {});
      };
      var p = flipVideo.play();
      if (p && p.then) p.catch(function () {
        // повторная попытка чуть позже (например, если кадр ещё не готов)
        setTimeout(retry, 160);
      });
    };
    if (flipVideo.getAttribute('src') !== src) {
      flipVideo.addEventListener('canplay', start, { once: true });
      flipVideo.src = src;
      flipVideo.load();
    } else {
      start();
    }
  }

  // Заранее подгружаем следующее видео, чтобы при перевороте сразу был кадр
  function preloadFlipVideo() {
    var src = FLIP_VIDEOS[state.flip.videoIndex % FLIP_VIDEOS.length];
    if (flipVideo.getAttribute('src') !== src) {
      flipVideo.muted = true;
      flipVideo.src = src;
      flipVideo.load();
    }
  }

  // Видео не загрузилось (файл недоступен / кодек) — переходим к следующему
  flipVideo.addEventListener('error', function () {
    if (playerScreen.hidden) return;
    if ((state.flip.errorCount || 0) >= FLIP_VIDEOS.length) return;
    state.flip.errorCount = (state.flip.errorCount || 0) + 1;
    var next = FLIP_VIDEOS[state.flip.videoIndex % FLIP_VIDEOS.length];
    state.flip.videoIndex++;
    preloadFlipVideo();
    if (state.flip.showing) startFlipVideo(next);
  });

  // Пока мини-окошко показывает видео, следим, чтобы оно действительно играло:
  // некоторые браузеры могут поставить видео на паузу сразу после запуска (без жеста
  // пользователя) — тогда повторно вызываем play().
  function stopFlipWatch() {
    if (state.flip.watch) { clearInterval(state.flip.watch); state.flip.watch = null; }
  }
  function startFlipWatch() {
    stopFlipWatch();
    state.flip.watch = setInterval(function () {
      if (playerScreen.hidden || !state.flip.showing) { stopFlipWatch(); return; }
      if (flipVideo.paused) {
        var p = flipVideo.play();
        if (p && p.catch) p.catch(function () {});
      }
    }, 350);
  }

  function flipTick() {
    if (playerScreen.hidden) return;
    if (!state.flip.showing) {
      // переворот: показываем одно из 4 видео (по кругу)
      var src = FLIP_VIDEOS[state.flip.videoIndex % FLIP_VIDEOS.length];
      state.flip.videoIndex++;
      state.flip.showing = true;
      flipCard.classList.add('flipped');
      flipFront.setAttribute('aria-hidden', 'true');
      flipBack.setAttribute('aria-hidden', 'false');
      startFlipVideo(src);
      startFlipWatch();
    } else {
      // возвращаемся к названию трека
      stopFlipWatch();
      state.flip.showing = false;
      flipCard.classList.remove('flipped');
      flipFront.setAttribute('aria-hidden', 'false');
      flipBack.setAttribute('aria-hidden', 'true');
      setTimeout(function () {
        if (!state.flip.showing) { try { flipVideo.pause(); } catch (e) {} }
      }, 900);
      // пока лицевая сторона — готовим следующее видео
      preloadFlipVideo();
    }
  }

  function resetFlipFront() {
    stopFlipWatch();
    state.flip.showing = false;
    flipCard.classList.remove('flipped');
    flipFront.setAttribute('aria-hidden', 'false');
    flipBack.setAttribute('aria-hidden', 'true');
    try { flipVideo.pause(); } catch (e) {}
    preloadFlipVideo();
  }

  // =========================================================
  //  ПЛЕЕР
  // =========================================================
  function ensureAudioContext() {
    if (state.audioCtx) {
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(function () {});
      return;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      state.audioCtx = new AC();
      var source = state.audioCtx.createMediaElementSource(audio);
      state.analyser = state.audioCtx.createAnalyser();
      state.analyser.fftSize = 256;
      state.analyser.smoothingTimeConstant = 0.82;
      source.connect(state.analyser);
      state.analyser.connect(state.audioCtx.destination);
      state.freqData = new Uint8Array(state.analyser.frequencyBinCount);
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(function () {});
    } catch (e) {
      state.audioCtx = null;
      state.analyser = null;
    }
  }

  function updatePlayIcon() {
    var playing = !audio.paused && !audio.ended;
    playIcon.style.display = playing ? 'none' : '';
    pauseIcon.style.display = playing ? '' : 'none';
    playBtn.setAttribute('aria-label', playing ? 'Пауза' : 'Плей');
  }

  function togglePlay() {
    if (playerScreen.hidden || !state.tracks.length) return;
    if (audio.paused || audio.ended) {
      ensureAudioContext();
      if (audio.ended) audio.currentTime = 0;
      if (!audio.src) { loadTrack(state.currentIndex >= 0 ? state.currentIndex : 0, true); return; }
      var p = audio.play();
      if (p && p.then) p.then(function () {
        if (state.vol.current < 0.01) fadeIn();
      }).catch(function () {});
    } else {
      audio.pause();
    }
  }

  playBtn.addEventListener('click', togglePlay);
  audio.addEventListener('play', updatePlayIcon);
  audio.addEventListener('pause', updatePlayIcon);
  audio.addEventListener('ended', updatePlayIcon);

  function seekBy(delta) {
    if (playerScreen.hidden || !isFinite(audio.duration)) return;
    audio.currentTime = Math.min(Math.max(audio.currentTime + delta, 0), audio.duration);
  }
  backBtn.addEventListener('click', function () { seekBy(-5); });
  forwardBtn.addEventListener('click', function () { seekBy(5); });
  prevBtn.addEventListener('click', function () { switchTo(state.currentIndex - 1); });
  nextBtn.addEventListener('click', function () { switchTo(state.currentIndex + 1); });

  // Громкость
  volume.addEventListener('input', function () {
    var v = parseFloat(volume.value);
    if (!isFinite(v)) v = 0.8;
    clearFade();
    state.fadingOut = false;
    state.fadeOutStarted = false;
    state.vol.target = v;
    state.vol.current = v;
    audio.volume = v;
    lsSet('moggflow.volume', volume.value);
  });

  // Скорость
  speed.addEventListener('change', function () {
    audio.playbackRate = parseFloat(speed.value);
    lsSet('moggflow.speed', speed.value);
    toast('Скорость: ' + speed.value + 'x');
  });

  // Прогресс-бар: клик и перетаскивание
  function seekFromPointer(e) {
    if (!isFinite(audio.duration) || audio.duration <= 0) return;
    var rect = progressWrap.getBoundingClientRect();
    var ratio = (e.clientX - rect.left) / rect.width;
    ratio = Math.min(Math.max(ratio, 0), 1);
    audio.currentTime = ratio * audio.duration;
    progressFill.style.width = (ratio * 100) + '%';
    progressThumb.style.left = (ratio * 100) + '%';
    currentTimeEl.textContent = L.formatTime(audio.currentTime);
  }
  progressWrap.addEventListener('pointerdown', function (e) {
    if (!isFinite(audio.duration) || audio.duration <= 0) return;
    state.dragging = true;
    try { progressWrap.setPointerCapture(e.pointerId); } catch (err) {}
    seekFromPointer(e);
  });
  progressWrap.addEventListener('pointermove', function (e) {
    if (state.dragging) seekFromPointer(e);
  });
  function endDrag(e) {
    if (!state.dragging) return;
    state.dragging = false;
    try { progressWrap.releasePointerCapture(e.pointerId); } catch (err) {}
  }
  progressWrap.addEventListener('pointerup', endDrag);
  progressWrap.addEventListener('pointercancel', endDrag);

  // =========================================================
  //  ВИЗУАЛИЗАТОР (AnalyserNode)
  // =========================================================
  function roundRect(ctx, x, y, w, h, r) {
    if (r > w / 2) r = w / 2;
    if (r > h / 2) r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawVisualizer() {
    var w = visualizer.width;
    var h = visualizer.height;
    visCtx.clearRect(0, 0, w, h);

    var bars = 44;
    var gap = 2;
    var bw = (w - gap * (bars - 1)) / bars;
    var hasData = !!(state.analyser && state.freqData && !audio.paused);
    if (hasData) {
      try { state.analyser.getByteFrequencyData(state.freqData); } catch (e) { hasData = false; }
    }

    for (var i = 0; i < bars; i++) {
      var v;
      if (hasData) {
        var fi = Math.floor((i / bars) * state.freqData.length * 0.72);
        v = state.freqData[fi] / 255;
      } else {
        v = state.reducedMotion ? 0.07 : 0.07 + 0.05 * Math.sin(Date.now() / 700 + i * 0.45);
      }
      if (state.reducedMotion) v = Math.min(v, 0.12);
      if (v < 0.02) v = 0.02;

      var bh = Math.max(2, v * (h - 8));
      var x = i * (bw + gap);
      var grad = visCtx.createLinearGradient(0, h, 0, h - bh);
      grad.addColorStop(0, state.vizA);
      grad.addColorStop(1, state.vizB);
      visCtx.fillStyle = grad;
      roundRect(visCtx, x, h - bh - 4, bw, bh, 2.5);
      visCtx.fill();
    }
  }

  // =========================================================
  //  ГЛАВНЫЙ ЦИКЛ UI
  // =========================================================
  var uiRaf = null;

  function updatePlaybackUI() {
    if (playerScreen.hidden) return;
    var t = audio.currentTime || 0;
    var dur = isFinite(audio.duration) ? audio.duration : 0;

    if (!state.dragging) {
      var ratio = dur > 0 ? Math.min(t / dur, 1) : 0;
      progressFill.style.width = (ratio * 100) + '%';
      progressThumb.style.left = (ratio * 100) + '%';
      progressWrap.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    }
    currentTimeEl.textContent = L.formatTime(t);
    durationEl.textContent = L.formatTime(dur);

    // плавное затухание перед переходом к следующему треку
    if (dur > 0 && !audio.paused && !state.fadeOutStarted && t > 1 && dur - t <= 2.4) {
      startFadeOut();
    }
  }

  function uiLoop() {
    if (!playerScreen.hidden) {
      updatePlaybackUI();
      drawVisualizer();
    }
    uiRaf = requestAnimationFrame(uiLoop);
  }

  // Резервное обновление UI по событиям аудио (rAF может быть приостановлен)
  audio.addEventListener('timeupdate', updatePlaybackUI);
  audio.addEventListener('loadedmetadata', updatePlaybackUI);

  // =========================================================
  //  КЛАВИАТУРА
  // =========================================================
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName ? e.target.tagName : '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;
    if (playerScreen.hidden) return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        togglePlay();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        seekBy(-5);
        break;
      case 'ArrowRight':
        e.preventDefault();
        seekBy(5);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setVolume(state.vol.target + 0.05);
        break;
      case 'ArrowDown':
        e.preventDefault();
        setVolume(state.vol.target - 0.05);
        break;
      default:
        break;
    }
  });

  function setVolume(v) {
    v = Math.min(Math.max(v, 0), 1);
    clearFade();
    state.fadingOut = false;
    state.fadeOutStarted = false;
    state.vol.target = v;
    state.vol.current = v;
    audio.volume = v;
    volume.value = String(v);
    lsSet('moggflow.volume', String(v));
    toast('Громкость: ' + Math.round(v * 100) + '%', 900);
  }

  // =========================================================
  //  ИНИЦИАЛИЗАЦИЯ
  // =========================================================
  function init() {
    // тема
    var savedTheme = lsGet('moggflow.theme', 'dark');
    applyTheme(savedTheme === 'light' ? 'light' : 'dark');

    // настройки плеера
    var savedVolume = parseFloat(lsGet('moggflow.volume', '0.8'));
    if (isFinite(savedVolume)) {
      savedVolume = Math.min(Math.max(savedVolume, 0), 1);
      state.vol.target = savedVolume;
      state.vol.current = savedVolume;
      audio.volume = savedVolume;
      volume.value = String(savedVolume);
    }
    var savedSpeed = lsGet('moggflow.speed', '1');
    if (savedSpeed === '0.75' || savedSpeed === '1' || savedSpeed === '1.25') {
      speed.value = savedSpeed;
      audio.playbackRate = parseFloat(savedSpeed);
    }

    // предпочтение уменьшенной анимации
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      state.reducedMotion = mq.matches;
      if (mq.addEventListener) mq.addEventListener('change', function (e) { state.reducedMotion = e.matches; });
    }

    // черновик текста (показывается, пока не загружены треки)
    state.draftText = lsGet('moggflow.draft', '');

    renderQueue();
    renderPlaylist();
    syncTextareaFromSelection();
    updatePlayIcon();

    // восстанавливаем сохранённые треки (аудио, названия/авторы, тексты)
    restoreSavedTracks();

    uiRaf = requestAnimationFrame(uiLoop);
  }

  init();

  // Для отладки в консоли (не влияет на работу)
  window.MoggApp = { state: state, audio: audio };
})();
