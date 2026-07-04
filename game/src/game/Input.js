export class Input {
  constructor(domElement) {
    this.keys = new Set();
    this.firePressed = false; // edge-triggered volley request
    this._fireHeld = false;

    const down = (e) => {
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === ' ' || k === 'spacebar') {
        e.preventDefault();
        if (!this._fireHeld) this.firePressed = true;
        this._fireHeld = true;
      }
    };
    const up = (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
      if (k === ' ' || k === 'spacebar') this._fireHeld = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);

    // mouse: left button also fires
    domElement.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        if (!this._mouseHeld) this.firePressed = true;
        this._mouseHeld = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this._mouseHeld = false;
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  has(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  // returns true once per press
  consumeFire() {
    const f = this.firePressed;
    this.firePressed = false;
    return f;
  }
}
