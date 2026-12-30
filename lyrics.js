/* =========================================================
   lyrics.js — подготовка текста песни: чистка и форматирование
   Глобальный объект: window.MoggLyrics
   ========================================================= */
(function (global) {
  'use strict';

  // Служебные пометки, строки с которыми удаляет «Очистить от служебных строк»
  var SERVICE_WORDS = [
    'припев', 'куплет', 'вступление', 'бридж', 'аутро', 'интро',
    'chorus', 'verse', 'intro', 'outro', 'bridge', 'hook', 'pre-chorus',
    'пре-хорус', 'пост-хорус', 'refrain', 'интерлюдия', 'проигрыш',
    'кода', 'coda', 'skit', 'инструментал'
  ];

  // LRC-таймкоды вида [00:12.34] — в тексте на странице не нужны
  var TIME_TAG_RE = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

  /** Секунды -> "м:сс" для отображения времени */
  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  /** Убирает LRC-таймкоды из строки, возвращает чистый текст */
  function stripTimeTags(line) {
    return String(line || '').replace(TIME_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
  }

  /** Является ли строка служебной пометкой («Припев», «Куплет 2» и т.п.) */
  function isServiceText(t) {
    var s = String(t || '').trim();
    if (!s) return true;
    var lower = s.toLowerCase();
    var cleaned = lower.replace(/[\[\](){}«»"'*#\d:.\-–—]/g, ' ').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < SERVICE_WORDS.length; i++) {
      var w = SERVICE_WORDS[i];
      if (cleaned === w) return true;
      if (cleaned.length <= w.length + 12 && new RegExp('(^|\\s)' + w.replace(/[-]/g, '\\-') + '(\\s|$)').test(cleaned)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Очистка текста от служебных строк.
   * Удаляет: пометки (припев/куплет/…), строки в [квадратных скобках],
   * строки только из таймкодов, пустые строки. Таймкоды из обычных строк вырезает,
   * оставляя сам текст.
   * Возвращает { text, removed: [string], keptCount }.
   */
  function cleanService(text) {
    var rawLines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    var removed = [];
    var kept = [];

    for (var i = 0; i < rawLines.length; i++) {
      var trimmed = rawLines[i].trim();
      if (!trimmed) continue; // пустые строки просто пропускаем

      var body = stripTimeTags(trimmed);

      // строка из одних таймкодов — служебная
      if (!body) { removed.push(trimmed); continue; }

      // пометки в квадратных скобках: [Куплет 1], [Припев] и т.п.
      if (/\[[^\]]*\]/.test(body)) { removed.push(trimmed); continue; }

      // служебные слова-пометки
      if (isServiceText(body)) { removed.push(trimmed); continue; }

      kept.push(body);
    }

    return { text: kept.join('\n'), removed: removed, keptCount: kept.length };
  }

  global.MoggLyrics = {
    formatTime: formatTime,
    stripTimeTags: stripTimeTags,
    isServiceText: isServiceText,
    cleanService: cleanService
  };
})(window);
