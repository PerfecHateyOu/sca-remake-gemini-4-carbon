export interface TouchCallbacks {
  onMove: (normX: number, normY: number) => void;
  onJumpState: (held: boolean) => void;
  onToggleSprint: () => boolean;
  onInteract: () => void;
  onPulse: () => void;
  onRecenterCamera: () => void;
}

export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly joyZone: HTMLDivElement;
  private readonly joyKnob: HTMLDivElement;
  private readonly sprintBtn: HTMLButtonElement;
  private userEnabled = false;
  private gameplayActive = false;
  private activePointerId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };

  constructor(container: HTMLElement, private readonly cb: TouchCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'touch-layer';

    this.joyZone = document.createElement('div');
    this.joyZone.className = 'touch-joystick-zone';
    this.joyZone.setAttribute('aria-label', 'Virtual movement joystick');

    this.joyKnob = document.createElement('div');
    this.joyKnob.className = 'touch-joystick-knob';
    this.joyZone.appendChild(this.joyKnob);

    const actions = document.createElement('div');
    actions.className = 'touch-action-cluster';

    const recenterBtn = document.createElement('button');
    recenterBtn.type = 'button';
    recenterBtn.className = 'touch-action-btn touch-recenter-btn';
    recenterBtn.textContent = 'Center Cam';
    recenterBtn.setAttribute('aria-label', 'Recenter Camera Behind Traveler');
    recenterBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    recenterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onRecenterCamera();
    });

    const interactBtn = document.createElement('button');
    interactBtn.type = 'button';
    interactBtn.className = 'touch-action-btn touch-interact-btn';
    interactBtn.textContent = 'Interact';
    interactBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    interactBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onInteract();
    });

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'touch-action-btn';
    jumpBtn.textContent = 'Jump';
    jumpBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      jumpBtn.classList.add('active');
      this.cb.onJumpState(true);
    });
    const endJump = () => {
      jumpBtn.classList.remove('active');
      this.cb.onJumpState(false);
    };
    jumpBtn.addEventListener('pointerup', endJump);
    jumpBtn.addEventListener('pointercancel', endJump);
    jumpBtn.addEventListener('pointerleave', endJump);

    this.sprintBtn = document.createElement('button');
    this.sprintBtn.type = 'button';
    this.sprintBtn.className = 'touch-action-btn';
    this.sprintBtn.textContent = 'Sprint';
    this.sprintBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.sprintBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const active = this.cb.onToggleSprint();
      this.sprintBtn.classList.toggle('active', active);
    });

    const pulseBtn = document.createElement('button');
    pulseBtn.type = 'button';
    pulseBtn.className = 'touch-action-btn';
    pulseBtn.textContent = 'Pulse';
    pulseBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    pulseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onPulse();
    });

    actions.append(recenterBtn, interactBtn, jumpBtn, this.sprintBtn, pulseBtn);
    this.root.append(this.joyZone, actions);
    container.appendChild(this.root);

    this.bindJoystick();

    // Auto-enable on coarse-pointer / touch-first devices
    const isTouchPrimary =
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches) ||
      (typeof navigator !== 'undefined' &&
        navigator.maxTouchPoints > 0 &&
        Math.min(window.innerWidth, window.innerHeight) <= 920);
    this.userEnabled = isTouchPrimary;
    this.syncVisibility();
  }

  private bindJoystick(): void {
    const maxRadius = 36;

    this.joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.activePointerId = e.pointerId;
      this.joyZone.setPointerCapture(e.pointerId);
      const rect = this.joyZone.getBoundingClientRect();
      this.joyOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      this.updateStick(e.clientX, e.clientY, maxRadius);
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.stopPropagation();
      this.updateStick(e.clientX, e.clientY, maxRadius);
    });

    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      this.activePointerId = null;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.cb.onMove(0, 0);
    };

    this.joyZone.addEventListener('pointerup', release);
    this.joyZone.addEventListener('pointercancel', release);
  }

  private updateStick(clientX: number, clientY: number, maxRadius: number): void {
    const dx = clientX - this.joyOrigin.x;
    const dy = clientY - this.joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxRadius, dist);
    const angle = Math.atan2(dy, dx);
    const ox = Math.cos(angle) * clamped;
    const oy = Math.sin(angle) * clamped;
    this.joyKnob.style.transform = `translate(${ox}px, ${oy}px)`;
    this.cb.onMove(ox / maxRadius, oy / maxRadius);
  }

  private syncVisibility(): void {
    const shouldShow = this.userEnabled && this.gameplayActive;
    this.root.style.display = shouldShow ? 'block' : 'none';
    if (!shouldShow && this.activePointerId !== null) {
      this.activePointerId = null;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.cb.onMove(0, 0);
      this.cb.onJumpState(false);
    }
  }

  /**
   * Automatically hides touch controls during Title, Prologue, Boss, Map, and Settings screens.
   */
  public setGameplayActive(active: boolean): void {
    if (this.gameplayActive === active) return;
    this.gameplayActive = active;
    this.syncVisibility();
  }

  public setVisible(v: boolean): void {
    this.userEnabled = v;
    this.syncVisibility();
  }

  public isVisible(): boolean {
    return this.userEnabled;
  }

  public isRenderedOnScreen(): boolean {
    return this.userEnabled && this.gameplayActive;
  }
}
