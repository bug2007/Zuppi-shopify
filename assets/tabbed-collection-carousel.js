class TabbedCollectionCarousel extends HTMLElement {
  #events;
  #observer;
  #panels = [];
  #tabs = [];
  #track;
  #positions = [0];
  #active = 0;
  #frame = 0;
  #timer;
  #visibilityObserver;
  #onScreen = false;
  #drag;
  #suppressClick = false;
  #clickTimer;

  connectedCallback() {
    this.#panels = [...this.querySelectorAll('[data-carousel-panel]')];
    if (!this.#panels.length) return;

    this.#events = new AbortController();
    const { signal } = this.#events;
    const tabs = this.querySelector('[data-carousel-tabs]');

    this.#tabs = this.#panels.map((panel, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = panel.id + '-tab';
      button.className = 'tabbed-collections__tab';
      button.textContent = panel.dataset.tabLabel;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', panel.id);
      button.addEventListener('click', () => this.#select(index), { signal });
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', button.id);
      const track = panel.querySelector('[data-carousel-track]');
      if (track) {
        track.addEventListener('scroll', this.#schedule, { passive: true, signal });
        track.addEventListener('pointerdown', this.#startDrag, { signal });
        track.addEventListener('dragstart', (event) => {
          if (this.#drag) event.preventDefault();
        }, { signal });
      }
      return button;
    });
    tabs.replaceChildren(...this.#tabs);
    tabs.hidden = this.#tabs.length === 1;
    tabs.addEventListener('keydown', this.#onKeydown, { signal });
    this.querySelector('[data-carousel-prev]').addEventListener('click', () => this.#move(this.#active - 1), { signal });
    this.querySelector('[data-carousel-next]').addEventListener('click', () => this.#move(this.#active + 1), { signal });
    this.querySelector('[data-carousel-dots]').addEventListener('click', (event) => {
      const dot = event.target.closest('[data-carousel-position]');
      if (dot) this.#move(Number(dot.dataset.carouselPosition));
    }, { signal });
    this.addEventListener('shopify:block:select', (event) => {
      const panel = event.target.closest('[data-carousel-panel]');
      const index = this.#panels.indexOf(panel);
      if (index >= 0) this.#select(index);
    }, { signal });
    window.addEventListener('pointermove', this.#dragMove, { signal });
    window.addEventListener('pointerup', this.#endDrag, { signal });
    window.addEventListener('pointercancel', this.#endDrag, { signal });
    this.addEventListener('click', (event) => {
      if (this.#suppressClick) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.#suppressClick = false;
      }
    }, { capture: true, signal });

    if (Number(this.dataset.autoplaySeconds) > 0) {
      this.#visibilityObserver = new IntersectionObserver(([entry]) => {
        this.#onScreen = entry.isIntersecting;
      });
      this.#visibilityObserver.observe(this);
    }
    this.#observer = new ResizeObserver(this.#schedule);
    this.#select(0);
  }

  disconnectedCallback() {
    this.#events?.abort();
    this.#observer?.disconnect();
    this.#visibilityObserver?.disconnect();
    this.#drag?.track.removeAttribute('data-dragging');
    this.#drag = undefined;
    clearInterval(this.#timer);
    clearTimeout(this.#clickTimer);
    this.#suppressClick = false;
    cancelAnimationFrame(this.#frame);
  }

  #select(index) {
    this.#tabs.forEach((button, tabIndex) => {
      const active = tabIndex === index;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      this.#panels[tabIndex].hidden = !active;
    });
    this.#observer.disconnect();
    this.#track = this.#panels[index].querySelector('[data-carousel-track]');
    if (this.#track) this.#observer.observe(this.#track);
    this.#restartAutoplay();
    this.#schedule();
  }

  #onKeydown = (event) => {
    const index = this.#tabs.indexOf(event.target);
    if (index < 0) return;
    const direction = getComputedStyle(this).direction === 'rtl' ? -1 : 1;
    let next;
    switch (event.key) {
      case 'ArrowRight': next = index + direction; break;
      case 'ArrowLeft': next = index - direction; break;
      case 'Home': next = 0; break;
      case 'End': next = this.#tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    next = (next + this.#tabs.length) % this.#tabs.length;
    this.#select(next);
    this.#tabs[next].focus();
  };

  #schedule = () => {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#render());
  };

  #render() {
    const track = this.#track;
    const max = track ? Math.max(0, track.scrollWidth - track.clientWidth) : 0;
    const positions = [0];
    if (max > 1) {
      const rtl = getComputedStyle(track).direction === 'rtl';
      const frame = track.getBoundingClientRect();
      const current = Math.abs(track.scrollLeft);
      for (const item of track.children) {
        const card = item.getBoundingClientRect();
        const offset = Math.min(max, Math.max(0, current + (rtl ? frame.right - card.right : card.left - frame.left)));
        if (offset - positions[positions.length - 1] > 1) positions.push(offset);
      }
    }
    this.#positions = positions;
    const offset = Math.abs(track?.scrollLeft ?? 0);
    this.#active = positions.reduce((closest, position, index) =>
      Math.abs(position - offset) < Math.abs(positions[closest] - offset) ? index : closest, 0);

    const arrows = this.querySelector('[data-carousel-arrows]');
    const hasOverflow = positions.length > 1;
    track?.toggleAttribute('data-scrollable', hasOverflow);
    const showArrows = this.hasAttribute('data-show-arrows') && hasOverflow;
    arrows.hidden = !showArrows;
    const previous = this.querySelector('[data-carousel-prev]');
    const next = this.querySelector('[data-carousel-next]');
    previous.hidden = next.hidden = !showArrows;
    previous.disabled = this.#active === 0;
    next.disabled = this.#active === positions.length - 1;

    const dots = this.querySelector('[data-carousel-dots]');
    dots.hidden = !this.hasAttribute('data-show-dots') || positions.length < 2;
    if (dots.hidden) return;

    if (dots.childElementCount !== positions.length) {
      dots.replaceChildren(...positions.map((_, index) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'tabbed-collections__dot';
        dot.dataset.carouselPosition = index;
        dot.setAttribute('aria-label', dots.dataset.slideLabel.replace('[index]', index + 1).replace('[length]', positions.length));
        return dot;
      }));
    }
    [...dots.children].forEach((dot, index) => dot.setAttribute('aria-current', String(index === this.#active)));
  }

  #restartAutoplay() {
    clearInterval(this.#timer);
    const delay = Number(this.dataset.autoplaySeconds) * 1000;
    if (!delay || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    this.#timer = setInterval(() => {
      if (!this.#onScreen || document.hidden || this.#drag || this.#positions.length < 2) return;
      if (this.#track?.matches(':hover, :focus-within')) return;
      this.#move((this.#active + 1) % this.#positions.length, false);
    }, delay);
  }

  #startDrag = (event) => {
    const track = event.currentTarget;
    if (
      event.pointerType !== 'mouse' || event.button !== 0 ||
      !track.hasAttribute('data-scrollable') ||
      event.target.closest('button, input, select, textarea, label, [contenteditable]')
    ) return;
    this.#drag = { track, pointerId: event.pointerId, x: event.clientX, left: track.scrollLeft, moved: false };
  };

  #dragMove = (event) => {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointerId) return;

    const delta = event.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(delta) < 6) return;
      drag.moved = true;
      drag.track.setAttribute('data-dragging', '');
      drag.track.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    drag.track.scrollLeft = drag.left - delta;
  };

  #endDrag = (event) => {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointerId) return;

    this.#drag = undefined;
    if (!drag.moved) return;

    drag.track.removeAttribute('data-dragging');
    this.#suppressClick = true;
    clearTimeout(this.#clickTimer);
    this.#clickTimer = setTimeout(() => { this.#suppressClick = false; }, 0);
    this.#render();
    this.#move(this.#active);
  };

  #move(index, restartAutoplay = true) {
    if (!this.#track || this.#positions[index] === undefined) return;
    const direction = getComputedStyle(this.#track).direction === 'rtl' ? -1 : 1;
    this.#track.scrollTo({
      left: direction * this.#positions[index],
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
    if (restartAutoplay) this.#restartAutoplay();
  }
}

if (!customElements.get('tabbed-collection-carousel')) {
  customElements.define('tabbed-collection-carousel', TabbedCollectionCarousel);
}
