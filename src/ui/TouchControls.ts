export interface TouchControlCallbacks {
  onMove: (nx: number, ny: number) => void;
  onJumpState: (held: boolean) => void;
  onToggleSprint: () => boolean;
  onInteract: () => void;
  onPulse: () => void;
}

/**
 * Responsive virtual thumbstick + traversal buttons for touch devices
 * (and optionally toggleable on desktop/hybrid screens).
 */
export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly stickZone: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private sprintBtn!: HTMLButtonElement;
  private activePointerId: number | null = null;
  private visible = false;

  constructor(parent: HTMLElement, private readonly callbacks: TouchControlCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'touch-layer';
    this.root.style.display = 'none';

    this.stickZone = document.createElement('div');
    this.stickZone.className = 'touch-joystick-zone';
    this.stickZone.setAttribute('aria-label', 'Movement Virtual Thumbstick');

    this.knob = document.createElement('div');
    this.knob.className = 'touch-joystick-knob';
    this.stickZone.appendChild(this.knob);

    const cluster = document.createElement('div');
    cluster.className = 'touch-action-cluster';

    const interactBtn = document.createElement('button');
    interactBtn.type = 'button';
    interactBtn.className = 'touch-action-btn';
    interactBtn.textContent = 'Interact';
    interactBtn.addEventListener('click', () => this.callbacks.onInteract());

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'touch-action-btn';
    jumpBtn.textContent = 'Jump / Glide';
    jumpBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.callbacks.onJumpState(true);
    });
    const endJump = () => this.callbacks.onJumpState(false);
    jumpBtn.addEventListener('pointerup', endJump);
    jumpBtn.addEventListener('pointercancel', endJump);
    jumpBtn.addEventListener('pointerleave', endJump);

    this.sprintBtn = document.createElement('button');
    this.sprintBtn.type = 'button';
    this.sprintBtn.className = 'touch-action-btn';
    this.sprintBtn.textContent = 'Sprint';
    this.sprintBtn.addEventListener('click', () => {
      const active = this.callbacks.onToggleSprint();
      this.sprintBtn.classList.toggle('active', active);
    });

    const pulseBtn = document.createElement('button');
    pulseBtn.type = 'button';
    pulseBtn.className = 'touch-action-btn';
    pulseBtn.textContent = 'Pulse';
    pulseBtn.addEventListener('click', () => this.callbacks.onPulse());

    cluster.append(interactBtn, jumpBtn, this.sprintBtn, pulseBtn);
    this.root.append(this.stickZone, cluster);
    parent.appendChild(this.root);

    this.bindStickEvents();

    // Auto-enable on coarse pointer / touch screens
    const isTouchDevice =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    this.setVisible(isTouchDevice);
  }

  private bindStickEvents(): void {
    const maxRadius = 38;

    const updateFromEvent = (clientX: number, clientY: number) => {
      const rect = this.stickZone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.callbacks.onMove(dx / maxRadius, dy / maxRadius);
    };

    this.stickZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.activePointerId = e.pointerId;
      this.stickZone.setPointerCapture(e.pointerId);
      updateFromEvent(e.clientX, e.clientY);
    });

    this.stickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      updateFromEvent(e.clientX, e.clientY);
    });

    const resetStick = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      this.activePointerId = null;
      this.knob.style.transform = 'translate(0px, 0px)';
      this.callbacks.onMove(0, 0);
    };

    this.stickZone.addEventListener('pointerup', resetStick);
    this.stickZone.addEventListener('pointercancel', resetStick);
  }

  public setVisible(show: boolean): void {
    this.visible = show;
    this.root.style.display = show ? 'block' : 'none';
  }

  public isVisible(): boolean {
    return this.visible;
  }
}
