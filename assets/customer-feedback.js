class CustomerFeedback extends HTMLElement {
  async connectedCallback() {
    const template = this.querySelector('template');
    if (!template || this.loading) return;

    this.loading = true;
    const params = new URLSearchParams({
      view: 'homepage',
      limit: this.dataset.limit,
      minRating: this.dataset.minRating,
      verified: this.dataset.verified,
      order: this.dataset.order,
    });

    try {
      const root = window.Shopify?.routes?.root ?? '/';
      const response = await fetch(`${root}apps/zuppi-reviews?${params}`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;

      const { reviews } = await response.json();
      if (!Array.isArray(reviews) || !reviews.length || !this.isConnected) return;

      const content = template.content.cloneNode(true);
      const products = new Map();
      content.querySelectorAll('.resource-list').forEach((list) => {
        list.querySelectorAll('[data-feedback-card]').forEach((card, index) => {
          const review = reviews[index];
          if (review) {
            this.renderReview(card, review);
            void this.renderProduct(card, review.productHandle, root, products);
          } else {
            (card.closest('slideshow-slide') ?? card).remove();
          }
        });
      });
      this.replaceChildren(content);
    } catch (error) {
      console.warn('Could not load customer feedback.', error);
    } finally {
      this.loading = false;
    }
  }

  renderReview(card, review) {
    const name = card.querySelector('[data-feedback-name]');
    const title = card.querySelector('[data-feedback-title]');
    const body = card.querySelector('.feedback-text__body');
    if (name) name.textContent = review.displayName;
    if (title) {
      title.textContent = review.title;
      if (!review.title.trim()) title.closest('.text-block')?.remove();
    }
    if (body) {
      body.textContent = review.body;
      body.style.whiteSpace = 'pre-line';
      if (!review.body.trim()) body.closest('.text-block')?.remove();
    }

    const avatar = card.querySelector('.feedback-avatar');
    if (avatar) {
      const words = review.displayName.trim().split(/\s+/);
      const first = Array.from(words[0])[0] ?? '';
      const last = words.length > 1 ? Array.from(words.at(-1))[0] : '';
      avatar.textContent = (first + last).toLocaleUpperCase();
      const palette = avatar.dataset.feedbackPalette?.match(/(?:rgba?\([^)]*\)|#[\da-f]+|[^,]+)(?=,|$)/gi);
      const color = palette?.[Array.from(review.displayName).length % 4];
      if (color?.trim()) avatar.style.setProperty('--feedback-avatar-background', color.trim());
    }

    const stars = card.querySelector('.feedback-stars__row');
    if (stars) {
      stars.setAttribute('aria-label', stars.dataset.feedbackRatingLabel.replace('__rating__', review.rating));
      stars.querySelectorAll('.feedback-stars__star').forEach((star, index) => {
        star.classList.toggle('feedback-stars__star--filled', index < review.rating);
      });
    }
    const numericRating = card.querySelector('.feedback-stars__number');
    if (numericRating) numericRating.textContent = review.rating;

    const badge = card.querySelector('.feedback-meta__verified');
    if (!review.verified || !review.hasDisplayName) badge?.remove();
    const date = card.querySelector('time');
    if (date) {
      date.dateTime = review.publishedAt;
      date.textContent = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
        dateStyle: 'medium',
      }).format(new Date(review.publishedAt));
    }

  }

  async renderProduct(card, handle, root, products) {
    const productBlock = card.querySelector('.feedback-product');
    if (!productBlock) return;
    if (!handle) {
      productBlock.remove();
      return;
    }
    productBlock.style.display = 'none';

    const path = `${root}products/${encodeURIComponent(handle)}`;
    if (!products.has(handle)) {
      products.set(handle, fetch(`${path}.js`, { headers: { Accept: 'application/json' } })
        .then((response) => response.ok ? response.json() : null)
        .catch(() => null));
    }
    const product = await products.get(handle);
    if (!product?.title) {
      productBlock.remove();
      return;
    }

    if (productBlock.matches('a')) productBlock.href = path;
    const name = productBlock.querySelector('.feedback-product__name');
    if (name) name.textContent = product.title;

    const media = productBlock.querySelector('.feedback-product__media');
    if (media && product.featured_image) {
      const image = new Image();
      const imageUrl = new URL(product.featured_image, window.location.origin);
      imageUrl.searchParams.set('width', '240');
      image.src = imageUrl.href;
      image.alt = product.title;
      image.loading = 'lazy';
      image.className = 'feedback-product__image';
      media.replaceChildren(image);
    } else {
      media?.remove();
    }

    const price = productBlock.querySelector('.feedback-product__price');
    const currency = window.Shopify?.currency?.active;
    if (price && currency && Number.isFinite(product.price)) {
      price.textContent = new Intl.NumberFormat(document.documentElement.lang || undefined, {
        style: 'currency',
        currency,
      }).format(product.price / 100);
    } else {
      price?.remove();
    }
    productBlock.style.removeProperty('display');
  }
}

if (!customElements.get('customer-feedback')) {
  customElements.define('customer-feedback', CustomerFeedback);
}
