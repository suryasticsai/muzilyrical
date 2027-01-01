// Muzilyrical — RAGina AI integration (https://suryasticsai.github.io/RAGina/)
// Floating in-browser AI companion for lyric enhancement and help.

export const RAGina = {
  baseUrl: 'https://suryasticsai.github.io/RAGina/',
  enabled: true,
  modal: null,
  btn: null,
  frame: null,

  init({ onEnhance } = {}) {
    this.onEnhance = onEnhance;
    this.createFloatingBtn();
    this.createModal();
  },

  createFloatingBtn() {
    if (this.btn) return;
    // Adopt the static FAB already in index.html if present (avoid duplicates)
    const existing = document.getElementById('ragina-fab');
    if (existing) {
      this.btn = existing;
      if (!existing.dataset.wired) {
        existing.dataset.wired = '1';
        existing.addEventListener('click', () => this.toggleModal());
      }
      return;
    }
    this.btn = document.createElement('button');
    this.btn.id = 'ragina-fab';
    this.btn.title = 'Ask RAGina AI';
    this.btn.innerHTML = '<span style="font-size:1.4rem">✨</span><span class="fab-label">RAGina</span>';
    this.btn.addEventListener('click', () => this.toggleModal());
    document.body.appendChild(this.btn);
  },

  createModal() {
    // Adopt the static modal already in index.html if present (avoid duplicate IDs)
    const existing = document.getElementById('ragina-modal');
    if (existing && existing.dataset.wired) { this.modal = existing; return; }
    if (existing) {
      this.modal = existing;
      this.modal.dataset.wired = '1';
    } else {
    this.modal = document.createElement('div');
    this.modal.id = 'ragina-modal';
    this.modal.innerHTML = `
      <div class="ragina-backdrop" id="ragina-backdrop"></div>
      <div class="ragina-dialog">
        <div class="ragina-header">
          <strong>RAGina — AI Companion</strong>
          <button id="ragina-close">✕</button>
        </div>
        <div class="ragina-body">
          <p class="small hint">RAGina is your in-browser AI companion. She helps you polish lyrics, write YouTube descriptions, and answer Muzilyrical questions — no API keys, no signup.</p>
          <div class="ragina-actions" style="display:flex;gap:8px;margin-top:10px">
            <button class="btn primary" id="ragina-open-tab">Open RAGina in new tab</button>
            <button class="btn" id="ragina-load-iframe">Load in-app</button>
          </div>
          <div id="ragina-iframe-wrap" style="display:none;margin-top:10px;border:1px solid var(--border);border-radius:8px;overflow:hidden;height:340px;background:#000">
            <iframe id="ragina-frame" src="" style="width:100%;height:100%;border:0" sandbox="allow-same-origin allow-scripts allow-popups"></iframe>
          </div>
          <div class="ragina-lyrics" style="margin-top:12px;padding:10px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;display:none">
            <div class="small hint">Paste lyrics to enhance with RAGina</div>
            <textarea id="ragina-lyric-input" rows="3" placeholder="Paste raw lyrics here…"></textarea>
            <div class="ctrl-row" style="margin-top:6px">
              <button class="btn small" id="ragina-enhance">✨ Enhance lyrics</button>
              <button class="btn small" id="ragina-enhance-youtube">📺 YouTube kit</button>
            </div>
            <div id="ragina-enhance-out" style="margin-top:8px;font-size:0.82rem;color:var(--text-muted);white-space:pre-wrap"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(this.modal);
    this.modal.dataset.wired = '1';
    }

    this.modal.querySelector('#ragina-close')?.addEventListener('click', () => this.close());
    this.modal.querySelector('#ragina-backdrop').addEventListener('click', () => this.close());
    this.modal.querySelector('#ragina-open-tab').addEventListener('click', () => {
      window.open(this.baseUrl, '_blank');
      this.close();
    });
    this.modal.querySelector('#ragina-load-iframe').addEventListener('click', () => {
      const wrap = this.modal.querySelector('#ragina-iframe-wrap');
      const frame = this.modal.querySelector('#ragina-frame');
      wrap.style.display = 'block';
      frame.src = this.baseUrl;
      this.closeLyricsPanel();
    });
    this.modal.querySelector('#ragina-enhance').addEventListener('click', () => this.enhanceLyrics());
    this.modal.querySelector('#ragina-enhance-youtube').addEventListener('click', () => this.enhanceYouTube());
  },

  toggleModal() {
    if (this.modal.style.display === 'flex') { this.close(); } else { this.open(); }
  },
  open() {
    this.modal.style.display = 'flex';
    this.btn?.classList.add('fab-open');
  },
  close() {
    this.modal.style.display = 'none';
    this.btn?.classList.remove('fab-open');
    this.closeLyricsPanel();
  },
  closeLyricsPanel() {
    const p = this.modal.querySelector('.ragina-lyrics');
    if (p) p.style.display = 'none';
  },
  openLyricsPanel() {
    const p = this.modal.querySelector('.ragina-lyrics');
    if (p) p.style.display = 'block';
  },

  /* Send current studio lyrics to RAGina context / enhance via Pro features */
  async enhanceLyrics() {
    const input = this.modal.querySelector('#ragina-lyric-input');
    const out = this.modal.querySelector('#ragina-enhance-out');
    const text = input.value.trim();
    if (!text) { out.textContent = 'Paste some lyrics first.'; return; }
    out.textContent = 'Asking RAGina…';
    this.openLyricsPanel();
    try {
      if (this.onEnhance) {
        const enhanced = await this.onEnhance(text);
        out.textContent = enhanced || text;
      } else {
        out.textContent = 'RAGina enhancement: connect onEnhance callback (see js/app.js).';
      }
    } catch (e) {
      out.textContent = 'RAGina unavailable — using local cleanup: ' + e.message;
    }
  },

  async enhanceYouTube() {
    const input = this.modal.querySelector('#ragina-lyric-input');
    const out = this.modal.querySelector('#ragina-enhance-out');
    const text = input.value.trim();
    if (!text) { out.textContent = 'Paste lyrics first.'; return; }
    out.textContent = 'Building YouTube kit…';
    this.openLyricsPanel();
    try {
      const title = 'Untitled — Artist';
      const desc = [
        `Song based on lyrics: ${text.slice(0, 80)}…`,
        '',
        '🎵 Fresh lyrical video made with Muzilyrical',
        '',
        'Lyrics:',
        text,
        '',
        '#music #lyrics #newrelease #sunoai #muzilyrical'
      ].join('\n');
      out.textContent = `TITLE: ${title}\n\nDESCRIPTION:\n${desc}\n\nTAGS: music, lyrics, sunoai, new song`;
    } catch (e) {
      out.textContent = 'Error: ' + e.message;
    }
  },

  /* Apply enhanced text back to the active studio lyric line */
  applyToActive(lineId) {
    const out = this.modal.querySelector('#ragina-enhance-out').textContent;
    if (!out || out.startsWith('Asking') || out.startsWith('Error') || out.startsWith('RAGina unavailable')) return;
    if (window.__studioLines__) {
      const line = window.__studioLines__.find(l => l.id === lineId);
      if (line) { line.text = out; Studio.saveLines(); }
    }
  }
};
