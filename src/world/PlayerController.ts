import * as THREE from 'three';
import { getTerrainSurface, TerrainSurface } from '../core/atmosphere';
import { getMissingOuterRegionsForCore, REGIONS } from '../core/regions';
import { GameSaveState } from '../core/types';
import {
  getRegionAtPosition,
  getTerrainHeight,
  WATER_LEVEL,
  WORLD_HALF_EXTENT,
} from '../core/worldData';
import { SimpleCollider } from './WorldScene';

// Pre-allocated scratch vectors to avoid per-frame allocations
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _desiredCamPos = new THREE.Vector3();
const _echoTarget = new THREE.Vector3();
const _pulseColor = new THREE.Color();

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(6, 10, 16, 0.56)');
    grad.addColorStop(0.6, 'rgba(6, 10, 16, 0.24)');
    grad.addColorStop(1, 'rgba(6, 10, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export interface PlayerAudioCallbacks {
  onBoundaryNotice: (msg: string) => void;
  onJumpChime: (isDoubleLeap: boolean) => void;
  onFootstep: (surface: TerrainSurface, isSprinting: boolean) => void;
  onLand: (surface: TerrainSurface, impactSpeed: number) => void;
}

export class PlayerController {
  public readonly travelerGroup = new THREE.Group();
  public readonly echoGroup = new THREE.Group();

  public position = new THREE.Vector3(-88, 2, -112);
  public velocity = new THREE.Vector3();
  public yaw = Math.PI * 0.75;
  public isGrounded = true;
  public isSprinting = false;
  public isGliding = false;
  private hasUsedAirLeap = false;

  // Kinesthetic movement feel timers
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private strideAccum = 0;
  private bodyScaleX = 1;
  private bodyScaleY = 1;
  private echoTwirlBoost = 0;
  private staffGlowBoost = 0;

  // Orbit camera parameters
  public cameraYaw = Math.PI * 0.75;
  public cameraPitch = 0.32;
  public cameraDistance = 8.6;
  private currentFov = 58;
  private cameraSensitivity = 1.0;
  private recenterTargetYaw: number | null = null;
  private recenterTargetPitch: number | null = null;

  // Input states
  private keysDown = new Set<string>();
  private touchMoveVector = { x: 0, y: 0 };
  private touchSprint = false;
  private touchJumpHeld = false;
  private isPointerDragging = false;
  private activeLookPointerId: number | null = null;
  private activeCanvasPointers = new Map<number, { x: number; y: number }>();
  private lastPinchDistance: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Character animated parts
  private bodyPivot = new THREE.Group();
  private cloakMesh!: THREE.Mesh;
  private scarfTailA!: THREE.Mesh;
  private scarfTailB!: THREE.Mesh;
  private glideWings!: THREE.Group;
  private staffGem!: THREE.Mesh;
  private staffGemMat!: THREE.MeshStandardMaterial;
  private contactShadow!: THREE.Mesh;

  // Echo companion parts & luminous trail
  private echoCoreMat!: THREE.MeshStandardMaterial;
  private echoRingA!: THREE.Mesh;
  private echoRingB!: THREE.Mesh;
  private echoLight!: THREE.PointLight;
  private echoTrailLine!: THREE.Line;
  private readonly echoTrailCount = 22;
  private echoTrailPositions!: Float32Array;
  private echoTrailUpdateAccum = 0;

  private boundaryNoticeCooldown = 0;
  public movementEnabled = true;

  private canHarmonicLeap = false;
  private canResonanceGlide = false;

  constructor(
    scene: THREE.Scene,
    private readonly domElement: HTMLElement,
    private readonly callbacks: PlayerAudioCallbacks
  ) {
    this.buildTravelerMesh();
    this.buildEchoCompanionMesh(scene);
    scene.add(this.travelerGroup);
    scene.add(this.echoGroup);

    this.position.y = getTerrainHeight(this.position.x, this.position.z);
    this.travelerGroup.position.copy(this.position);
    this.echoGroup.position.set(
      this.position.x + 1.6,
      this.position.y + 2.2,
      this.position.z - 1.2
    );
    this.resetEchoTrail();

    this.bindInputEvents();
  }

  private buildTravelerMesh(): void {
    this.travelerGroup.add(this.bodyPivot);

    // Soft radial contact shadow grounded to terrain beneath feet
    const shadowGeo = new THREE.CircleGeometry(0.92, 20);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.position.y = 0.03;
    this.travelerGroup.add(this.contactShadow);

    // Expressive woven traveler cloak
    this.cloakMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.7, 1.68, 10),
      new THREE.MeshStandardMaterial({
        color: '#285373',
        roughness: 0.72,
        metalness: 0.04,
        flatShading: true,
      })
    );
    this.cloakMesh.position.y = 0.88;
    this.cloakMesh.castShadow = true;
    this.bodyPivot.add(this.cloakMesh);

    // Gold embroidered cloak hem ring
    const hemTrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.045, 6, 18),
      new THREE.MeshStandardMaterial({
        color: '#e8b960',
        metalness: 0.45,
        roughness: 0.38,
      })
    );
    hemTrim.rotation.x = Math.PI / 2;
    hemTrim.position.y = 0.14;
    this.bodyPivot.add(hemTrim);

    // Warm woven shoulder mantle
    const mantle = new THREE.Mesh(
      new THREE.ConeGeometry(0.58, 0.66, 10),
      new THREE.MeshStandardMaterial({
        color: '#e8b960',
        roughness: 0.52,
        flatShading: true,
      })
    );
    mantle.position.y = 1.48;
    mantle.castShadow = true;
    this.bodyPivot.add(mantle);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 12, 12),
      new THREE.MeshStandardMaterial({ color: '#f2d9c2', roughness: 0.6 })
    );
    head.position.y = 1.92;
    this.bodyPivot.add(head);

    const hood = new THREE.Mesh(
      new THREE.ConeGeometry(0.43, 0.5, 9),
      new THREE.MeshStandardMaterial({ color: '#21455e', roughness: 0.68, flatShading: true })
    );
    hood.position.set(0, 2.22, -0.04);
    hood.rotation.x = -0.18;
    hood.castShadow = true;
    this.bodyPivot.add(hood);

    // Articulated two-segment flowing harmonic scarf anchored at shoulder collar
    const scarfMat = new THREE.MeshStandardMaterial({
      color: '#f0b84b',
      emissive: '#8f5d12',
      emissiveIntensity: 0.35,
      roughness: 0.52,
    });
    const scarfGeoA = new THREE.BoxGeometry(0.24, 0.06, 0.62);
    scarfGeoA.translate(0, 0, -0.31);
    this.scarfTailA = new THREE.Mesh(scarfGeoA, scarfMat);
    this.scarfTailA.position.set(0, 1.54, -0.24);
    this.scarfTailA.rotation.x = -0.82;
    this.bodyPivot.add(this.scarfTailA);

    const scarfGeoB = new THREE.BoxGeometry(0.19, 0.05, 0.52);
    scarfGeoB.translate(0, 0, -0.26);
    this.scarfTailB = new THREE.Mesh(scarfGeoB, scarfMat);
    this.scarfTailB.position.set(0, 0, -0.58);
    this.scarfTailB.rotation.x = -0.22;
    this.scarfTailA.add(this.scarfTailB);

    // Chime-staff with brass ring & audio-reactive crystal gem
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.055, 2.15, 6),
      new THREE.MeshStandardMaterial({ color: '#6b4c34', roughness: 0.82 })
    );
    staff.position.set(0.52, 1.15, 0.12);
    staff.rotation.z = -0.1;
    this.bodyPivot.add(staff);

    const staffCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.03, 6, 14),
      new THREE.MeshStandardMaterial({ color: '#f0c265', metalness: 0.75, roughness: 0.25 })
    );
    staffCollar.position.set(0.61, 2.22, 0.12);
    this.bodyPivot.add(staffCollar);

    this.staffGemMat = new THREE.MeshStandardMaterial({
      color: '#7ee8e2',
      emissive: '#5ce0d8',
      emissiveIntensity: 0.9,
      roughness: 0.15,
      metalness: 0.2,
    });
    this.staffGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), this.staffGemMat);
    this.staffGem.position.set(0.62, 2.25, 0.12);
    this.bodyPivot.add(this.staffGem);

    // Unfurling Resonance Glide Light-Wings
    this.glideWings = new THREE.Group();
    const wingMat = new THREE.MeshBasicMaterial({
      color: '#8cf7eb',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const leftWing = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.76), wingMat);
    leftWing.position.set(-0.98, 1.48, -0.1);
    leftWing.rotation.set(0.25, 0.18, 0.18);
    const rightWing = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.76), wingMat);
    rightWing.position.set(0.98, 1.48, -0.1);
    rightWing.rotation.set(0.25, -0.18, -0.18);
    this.glideWings.add(leftWing, rightWing);
    this.glideWings.visible = false;
    this.bodyPivot.add(this.glideWings);
  }

  private buildEchoCompanionMesh(scene: THREE.Scene): void {
    this.echoCoreMat = new THREE.MeshStandardMaterial({
      color: '#fff5cc',
      emissive: '#ffe082',
      emissiveIntensity: 1.3,
      roughness: 0.15,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), this.echoCoreMat);
    this.echoGroup.add(core);

    const ringMatA = new THREE.MeshStandardMaterial({
      color: '#7ee8e2',
      emissive: '#64ded7',
      emissiveIntensity: 0.9,
      metalness: 0.6,
      roughness: 0.2,
    });
    const ringMatB = new THREE.MeshStandardMaterial({
      color: '#ffd166',
      emissive: '#f5b841',
      emissiveIntensity: 0.85,
      metalness: 0.6,
      roughness: 0.2,
    });

    this.echoRingA = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.04, 6, 22), ringMatA);
    this.echoRingB = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.035, 6, 22), ringMatB);
    this.echoRingB.rotation.x = Math.PI / 2;

    // Warm lantern point light carried by Echo (illuminates Traveler & paths at twilight/night!)
    this.echoLight = new THREE.PointLight('#ffe8b3', 2.4, 16, 1.8);
    this.echoGroup.add(this.echoRingA, this.echoRingB, this.echoLight);

    // Subtle tapered luminous sparkle trail behind Echo (no harsh 1px polyline artifacts)
    this.echoTrailPositions = new Float32Array(this.echoTrailCount * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.echoTrailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: '#8cf0e8',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.echoTrailLine = new THREE.Line(trailGeo, trailMat);
    this.echoTrailLine.visible = false;
    scene.add(this.echoTrailLine);
  }

  private resetEchoTrail(): void {
    const p = this.echoGroup.position;
    for (let i = 0; i < this.echoTrailCount; i++) {
      this.echoTrailPositions[i * 3] = p.x;
      this.echoTrailPositions[i * 3 + 1] = p.y;
      this.echoTrailPositions[i * 3 + 2] = p.z;
    }
    const attr = this.echoTrailLine.geometry.attributes.position as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  /**
   * Pulses the Traveler's staff crystal, Echo's lantern glow, and Echo's spin in the played stone's color.
   */
  public pulseResonance(colorHex: string): void {
    _pulseColor.set(colorHex);
    this.staffGemMat.color.copy(_pulseColor);
    this.staffGemMat.emissive.copy(_pulseColor);
    this.echoCoreMat.emissive.copy(_pulseColor);
    this.echoLight.color.copy(_pulseColor).lerp(new THREE.Color('#fff1cc'), 0.45);
    this.staffGlowBoost = 1.6;
    this.echoTwirlBoost = 1.25;
  }

  public clearHeldInputs(): void {
    this.keysDown.clear();
    this.isPointerDragging = false;
    this.activeLookPointerId = null;
    this.activeCanvasPointers.clear();
    this.lastPinchDistance = null;
    this.touchMoveVector.x = 0;
    this.touchMoveVector.y = 0;
    this.touchJumpHeld = false;
  }

  private bindInputEvents(): void {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      const wasDown = this.keysDown.has(code);
      this.keysDown.add(code);

      if (!this.movementEnabled) return;
      if (code === 'Space' && !wasDown) {
        this.jumpBufferTimer = 0.13;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.clearHeldInputs();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clearHeldInputs();
      }
    });

    this.domElement.style.touchAction = 'none';

    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      this.activeCanvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activeCanvasPointers.size === 1) {
        this.isPointerDragging = true;
        this.activeLookPointerId = e.pointerId;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.lastPinchDistance = null;
      } else if (this.activeCanvasPointers.size === 2) {
        const pts = Array.from(this.activeCanvasPointers.values());
        this.lastPinchDistance = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.isPointerDragging = false;
        this.activeLookPointerId = null;
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.activeCanvasPointers.has(e.pointerId)) return;
      this.activeCanvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Two-finger pinch-to-zoom on touch screens
      if (this.activeCanvasPointers.size === 2 && this.movementEnabled) {
        const pts = Array.from(this.activeCanvasPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDistance !== null) {
          const delta = this.lastPinchDistance - dist;
          this.cameraDistance = THREE.MathUtils.clamp(
            this.cameraDistance + delta * 0.025,
            4.8,
            16.5
          );
        }
        this.lastPinchDistance = dist;
        return;
      }

      if (!this.isPointerDragging || this.activeLookPointerId !== e.pointerId) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.recenterTargetYaw = null;
      this.recenterTargetPitch = null;
      const touchBoost = e.pointerType === 'touch' ? 1.2 : 1.0;
      this.cameraYaw -= dx * 0.0055 * this.cameraSensitivity * touchBoost;
      this.cameraPitch = THREE.MathUtils.clamp(
        this.cameraPitch + dy * 0.0045 * this.cameraSensitivity * touchBoost,
        0.08,
        1.15
      );
    });

    const releasePointer = (e: PointerEvent) => {
      if (!this.activeCanvasPointers.has(e.pointerId)) return;
      this.activeCanvasPointers.delete(e.pointerId);
      if (this.activeCanvasPointers.size < 2) {
        this.lastPinchDistance = null;
      }
      if (this.activeCanvasPointers.size === 1) {
        const [remId, pt] = Array.from(this.activeCanvasPointers.entries())[0];
        this.activeLookPointerId = remId;
        this.lastPointerX = pt.x;
        this.lastPointerY = pt.y;
        this.isPointerDragging = true;
      } else {
        this.isPointerDragging = false;
        this.activeLookPointerId = null;
      }
    };

    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (!this.movementEnabled) return;
        this.cameraDistance = THREE.MathUtils.clamp(
          this.cameraDistance + e.deltaY * 0.006,
          4.8,
          16.5
        );
      },
      { passive: true }
    );
  }

  public setTouchMove(x: number, y: number): void {
    this.touchMoveVector.x = x;
    this.touchMoveVector.y = y;
  }

  public rotateCameraByDelta(dx: number, dy: number): void {
    this.recenterTargetYaw = null;
    this.recenterTargetPitch = null;
    this.cameraYaw -= dx * 0.0065 * this.cameraSensitivity;
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch + dy * 0.005 * this.cameraSensitivity,
      0.08,
      1.15
    );
  }

  /**
   * Smoothly aligns the orbit camera directly behind the Traveler's facing direction (F key).
   */
  public recenterCameraBehindTraveler(): void {
    this.recenterTargetYaw = this.yaw + Math.PI;
    this.recenterTargetPitch = 0.25;
  }

  public setTouchSprint(active: boolean): void {
    this.touchSprint = active;
  }

  public setTouchJump(held: boolean): void {
    const justPressed = held && !this.touchJumpHeld;
    this.touchJumpHeld = held;
    if (justPressed && this.movementEnabled) {
      this.jumpBufferTimer = 0.13;
    }
  }

  public triggerJump(): void {
    if (this.isGrounded || this.coyoteTimer > 0) {
      this.velocity.y = 9.5;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.hasUsedAirLeap = false;
      this.bodyScaleX = 0.86;
      this.bodyScaleY = 1.18;
      this.callbacks.onJumpChime(false);
    } else if (this.canHarmonicLeap && !this.hasUsedAirLeap) {
      this.velocity.y = 9.9;
      this.hasUsedAirLeap = true;
      this.bodyScaleX = 0.84;
      this.bodyScaleY = 1.22;
      this.callbacks.onJumpChime(true);
    }
  }

  public teleportTo(x: number, z: number): void {
    const y = Math.max(WATER_LEVEL - 0.1, getTerrainHeight(x, z));
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.isGrounded = true;
    this.coyoteTimer = 0.11;
    this.jumpBufferTimer = 0;
    this.travelerGroup.position.copy(this.position);
    this.echoGroup.position.set(x + 1.5, y + 2.2, z + 1.2);
    this.resetEchoTrail();
  }

  /**
   * Immediately snaps the third-person camera behind the Traveler at eye level
   * (used when transitioning from the aerial Title Screen tour or after Waystone travel).
   */
  public snapCamera(camera: THREE.PerspectiveCamera): void {
    _camTarget.set(this.position.x, this.position.y + 1.9, this.position.z);
    const horizDist = Math.cos(this.cameraPitch) * this.cameraDistance;
    const vertDist = Math.sin(this.cameraPitch) * this.cameraDistance;
    _desiredCamPos.set(
      _camTarget.x + Math.sin(this.cameraYaw) * horizDist,
      _camTarget.y + vertDist,
      _camTarget.z + Math.cos(this.cameraYaw) * horizDist
    );
    const camTerrainFloor = getTerrainHeight(_desiredCamPos.x, _desiredCamPos.z) + 0.9;
    if (_desiredCamPos.y < camTerrainFloor) {
      _desiredCamPos.y = camTerrainFloor;
    }
    camera.position.copy(_desiredCamPos);
    camera.lookAt(_camTarget);
  }

  public update(
    dt: number,
    elapsed: number,
    camera: THREE.PerspectiveCamera,
    colliders: readonly SimpleCollider[],
    state: GameSaveState,
    activeUpdraftLift: number,
    echoPoiHint?: { x: number; z: number } | null,
    updateCamera: boolean = true
  ): { movedDistance: number; rotatedCamera: boolean; horizSpeed: number } {
    const clampedDt = Math.min(0.05, dt);
    this.boundaryNoticeCooldown = Math.max(0, this.boundaryNoticeCooldown - clampedDt);
    this.staffGlowBoost = Math.max(0, this.staffGlowBoost - clampedDt * 2.1);
    this.echoTwirlBoost = Math.max(0, this.echoTwirlBoost - clampedDt * 1.4);

    this.canResonanceGlide = state.unlockedAbilities.includes('resonance_glide');
    this.canHarmonicLeap = state.unlockedAbilities.includes('harmonic_leap');
    this.cameraSensitivity = THREE.MathUtils.clamp(
      state.controls?.cameraSensitivity ?? 1.0,
      0.5,
      1.8
    );

    let inputX = this.touchMoveVector.x;
    let inputZ = this.touchMoveVector.y;
    let rotatedCam = this.isPointerDragging;

    if (this.movementEnabled) {
      if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) inputZ -= 1;
      if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) inputZ += 1;
      if (this.keysDown.has('KeyA')) inputX -= 1;
      if (this.keysDown.has('KeyD')) inputX += 1;

      if (this.keysDown.has('ArrowLeft')) {
        this.recenterTargetYaw = null;
        this.cameraYaw += clampedDt * 1.9 * this.cameraSensitivity;
        rotatedCam = true;
      }
      if (this.keysDown.has('ArrowRight')) {
        this.recenterTargetYaw = null;
        this.cameraYaw -= clampedDt * 1.9 * this.cameraSensitivity;
        rotatedCam = true;
      }
    } else {
      inputX = 0;
      inputZ = 0;
    }

    const inputLen = Math.hypot(inputX, inputZ);
    if (inputLen > 1) {
      inputX /= inputLen;
      inputZ /= inputLen;
    }

    this.isSprinting =
      this.movementEnabled &&
      inputLen > 0.15 &&
      (this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight') || this.touchSprint);

    // Camera-relative movement direction on XZ plane
    _forward.set(-Math.sin(this.cameraYaw), 0, -Math.cos(this.cameraYaw)).normalize();
    _right.set(Math.cos(this.cameraYaw), 0, -Math.sin(this.cameraYaw)).normalize();

    _moveDir
      .set(0, 0, 0)
      .addScaledVector(_right, inputX)
      .addScaledVector(_forward, -inputZ);

    const maxSpeed = this.isSprinting ? 14.8 : this.isGliding ? 12.8 : 9.6;
    let targetVx = 0;
    let targetVz = 0;

    if (_moveDir.lengthSq() > 0.001) {
      _moveDir.normalize();
      targetVx = _moveDir.x * maxSpeed;
      targetVz = _moveDir.z * maxSpeed;

      const targetYaw = Math.atan2(_moveDir.x, _moveDir.z);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1 - Math.exp(-13 * clampedDt));
    }

    // Smooth exponential horizontal inertia
    const accelLambda = this.isGrounded ? 13 : 5.5;
    this.velocity.x = THREE.MathUtils.damp(this.velocity.x, targetVx, accelLambda, clampedDt);
    this.velocity.z = THREE.MathUtils.damp(this.velocity.z, targetVz, accelLambda, clampedDt);

    const stepX = this.velocity.x * clampedDt;
    const stepZ = this.velocity.z * clampedDt;
    this.position.x += stepX;
    this.position.z += stepZ;
    const movedDistance = Math.hypot(stepX, stepZ);
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // Coyote time & jump buffer execution
    if (this.isGrounded) {
      this.coyoteTimer = 0.11;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - clampedDt);
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - clampedDt);
      if (this.isGrounded || this.coyoteTimer > 0 || (this.canHarmonicLeap && !this.hasUsedAirLeap)) {
        this.jumpBufferTimer = 0;
        this.triggerJump();
      }
    }

    // Vertical physics: Jump, Resonance Glide, Thermal Updrafts
    const holdingJump =
      this.movementEnabled && (this.keysDown.has('Space') || this.touchJumpHeld);

    if (activeUpdraftLift > 0 && (!this.isGrounded || holdingJump)) {
      this.isGrounded = false;
      this.velocity.y = THREE.MathUtils.lerp(
        this.velocity.y,
        activeUpdraftLift,
        clampedDt * 4.5
      );
    }

    this.isGliding =
      !this.isGrounded && this.canResonanceGlide && holdingJump && this.velocity.y < 1.5;

    const gravity = this.isGliding ? -4.5 : -22.5;
    this.velocity.y += gravity * clampedDt;
    if (this.isGliding && this.velocity.y < -2.2) {
      this.velocity.y = -2.2;
    }

    this.position.y += this.velocity.y * clampedDt;

    // Obstacle collider sliding & world boundaries
    this.resolveCollisionsAndGates(colliders, state);

    const groundY = Math.max(
      WATER_LEVEL - 0.22,
      getTerrainHeight(this.position.x, this.position.z)
    );
    const wasGrounded = this.isGrounded;
    const fallSpeed = -this.velocity.y;

    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.isGrounded = true;
      this.isGliding = false;
      this.hasUsedAirLeap = false;

      if (!wasGrounded && fallSpeed > 3.2) {
        this.bodyScaleX = 1.16;
        this.bodyScaleY = 0.84;
        const reg = getRegionAtPosition(this.position.x, this.position.z);
        const surface = getTerrainSurface(this.position.x, this.position.z, this.position.y, reg);
        this.callbacks.onLand(surface, fallSpeed);
      }
    } else if (this.position.y > groundY + 0.35) {
      this.isGrounded = false;
    }

    // Distance-synced terrain footsteps
    if (this.isGrounded && movedDistance > 0.001 && horizSpeed > 1.2) {
      this.strideAccum += movedDistance;
      const stepStride = this.isSprinting ? 3.2 : 2.55;
      if (this.strideAccum >= stepStride) {
        this.strideAccum -= stepStride;
        const reg = getRegionAtPosition(this.position.x, this.position.z);
        const surface = getTerrainSurface(this.position.x, this.position.z, this.position.y, reg);
        this.callbacks.onFootstep(surface, this.isSprinting);
      }
    } else {
      this.strideAccum = Math.min(this.strideAccum, 1.2);
    }

    // Update Traveler visual pose, squash/stretch, scarf flutter, and contact shadow
    this.bodyScaleX = THREE.MathUtils.damp(this.bodyScaleX, 1, 11, clampedDt);
    this.bodyScaleY = THREE.MathUtils.damp(this.bodyScaleY, 1, 11, clampedDt);
    this.bodyPivot.scale.set(this.bodyScaleX, this.bodyScaleY, this.bodyScaleX);

    this.travelerGroup.position.copy(this.position);
    this.travelerGroup.rotation.y = this.yaw;
    this.glideWings.visible = this.isGliding;

    const altitude = Math.max(0, this.position.y - groundY);
    this.contactShadow.position.y = -altitude + 0.03;
    const shadowScale = Math.max(0.32, 1 - altitude * 0.08);
    this.contactShadow.scale.setScalar(shadowScale);
    (this.contactShadow.material as THREE.MeshBasicMaterial).opacity =
      0.78 * Math.max(0.2, 1 - altitude * 0.12);

    const gaitBob =
      !state.accessibility.reduceMotion && this.isGrounded && horizSpeed > 0.8
        ? Math.abs(Math.sin(this.strideAccum * (Math.PI / 2.55))) * 0.11
        : 0;
    this.cloakMesh.position.y = 0.88 + gaitBob;

    // Expressive flowing two-segment scarf wave draping cleanly down the Traveler's back
    const speedRatio = Math.min(1, horizSpeed / 14);
    const wave = state.accessibility.reduceMotion
      ? 0
      : Math.sin(elapsed * (6.5 + speedRatio * 6)) * (0.06 + speedRatio * 0.14);
    this.scarfTailA.rotation.x = -0.84 + speedRatio * 0.54 + wave;
    this.scarfTailB.rotation.x = -0.22 + speedRatio * 0.24 + wave * 1.35;

    // Staff crystal pulse decay
    this.staffGem.rotation.y += clampedDt * (1.8 + this.staffGlowBoost * 4);
    this.staffGemMat.emissiveIntensity = 0.8 + this.staffGlowBoost * 1.3;
    const gemScale = 1 + this.staffGlowBoost * 0.24;
    this.staffGem.scale.setScalar(gemScale);

    // Update Echo Companion smoothly orbiting (or leaning toward POI hint)
    const orbitAngle = elapsed * (state.accessibility.reduceMotion ? 0.25 : 1.15);
    let offsetX = Math.cos(orbitAngle) * 1.65;
    let offsetZ = Math.sin(orbitAngle) * 1.65;
    if (echoPoiHint) {
      const dx = echoPoiHint.x - this.position.x;
      const dz = echoPoiHint.z - this.position.z;
      const d = Math.max(1, Math.hypot(dx, dz));
      offsetX = THREE.MathUtils.lerp(offsetX, (dx / d) * 2.6, 0.65);
      offsetZ = THREE.MathUtils.lerp(offsetZ, (dz / d) * 2.6, 0.65);
    }

    _echoTarget.set(
      this.position.x + offsetX,
      this.position.y +
        2.35 +
        (state.accessibility.reduceMotion ? 0 : Math.sin(elapsed * 2.4) * 0.24),
      this.position.z + offsetZ
    );
    const echoAlpha = 1 - Math.exp(-5.8 * clampedDt);
    this.echoGroup.position.lerp(_echoTarget, echoAlpha);
    this.echoRingA.rotation.y += clampedDt * (2.2 + this.echoTwirlBoost * 7.0);
    this.echoRingB.rotation.z += clampedDt * (1.7 + this.echoTwirlBoost * 6.0);
    this.echoCoreMat.emissiveIntensity = 1.2 + this.echoTwirlBoost * 1.2;
    this.echoLight.intensity = 2.2 + this.echoTwirlBoost * 1.6;

    // Update Echo luminous ribbon trail at ~35Hz
    this.echoTrailUpdateAccum += clampedDt;
    if (this.echoTrailUpdateAccum >= 0.028) {
      this.echoTrailUpdateAccum = 0;
      for (let i = this.echoTrailCount - 1; i > 0; i--) {
        this.echoTrailPositions[i * 3] = this.echoTrailPositions[(i - 1) * 3];
        this.echoTrailPositions[i * 3 + 1] = this.echoTrailPositions[(i - 1) * 3 + 1];
        this.echoTrailPositions[i * 3 + 2] = this.echoTrailPositions[(i - 1) * 3 + 2];
      }
      this.echoTrailPositions[0] = this.echoGroup.position.x;
      this.echoTrailPositions[1] = this.echoGroup.position.y;
      this.echoTrailPositions[2] = this.echoGroup.position.z;
      const attr = this.echoTrailLine.geometry.attributes.position as THREE.BufferAttribute;
      attr.needsUpdate = true;
    }

    // Smooth F-key recenter OR optional gentle Auto-Follow Camera while walking
    if (this.recenterTargetYaw !== null) {
      let yawDiff = this.recenterTargetYaw - this.cameraYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.cameraYaw += yawDiff * (1 - Math.exp(-8.5 * clampedDt));
      if (this.recenterTargetPitch !== null) {
        this.cameraPitch = THREE.MathUtils.damp(
          this.cameraPitch,
          this.recenterTargetPitch,
          8.5,
          clampedDt
        );
      }
      if (Math.abs(yawDiff) < 0.015) {
        this.recenterTargetYaw = null;
        this.recenterTargetPitch = null;
      }
    } else if (
      (state.controls?.autoFollowCamera ?? true) &&
      this.movementEnabled &&
      !this.isPointerDragging &&
      !this.keysDown.has('ArrowLeft') &&
      !this.keysDown.has('ArrowRight') &&
      Math.abs(inputX) > 0.25 &&
      inputZ <= 0.15 &&
      horizSpeed > 2.2
    ) {
      // Gently drift camera behind strafing/turning motion so newcomers feel effortless steering
      const behindYaw = this.yaw + Math.PI;
      let diff = behindYaw - this.cameraYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.cameraYaw += diff * (1 - Math.exp(-1.35 * clampedDt));
    }

    // Update Third-Person Camera with exponential damping, dynamic FOV, and terrain clearance
    if (updateCamera) {
      _camTarget.set(this.position.x, this.position.y + 1.9, this.position.z);
      const horizDist = Math.cos(this.cameraPitch) * this.cameraDistance;
      const vertDist = Math.sin(this.cameraPitch) * this.cameraDistance;

      _desiredCamPos.set(
        _camTarget.x + Math.sin(this.cameraYaw) * horizDist,
        _camTarget.y + vertDist,
        _camTarget.z + Math.cos(this.cameraYaw) * horizDist
      );

      const camTerrainFloor = getTerrainHeight(_desiredCamPos.x, _desiredCamPos.z) + 0.9;
      if (_desiredCamPos.y < camTerrainFloor) {
        _desiredCamPos.y = camTerrainFloor;
      }

      const camLambda = state.accessibility.reduceMotion ? 40 : 8.5;
      const camAlpha = 1 - Math.exp(-camLambda * clampedDt);
      camera.position.lerp(_desiredCamPos, camAlpha);
      camera.lookAt(_camTarget);

      // Subtle dynamic FOV kick when sprinting or resonance gliding
      const targetFov = state.accessibility.reduceMotion
        ? 58
        : this.isGliding
        ? 64
        : this.isSprinting
        ? 62.5
        : 58;
      const nextFov = THREE.MathUtils.damp(this.currentFov, targetFov, 5.5, clampedDt);
      if (Math.abs(nextFov - this.currentFov) > 0.02) {
        this.currentFov = nextFov;
        camera.fov = this.currentFov;
        camera.updateProjectionMatrix();
      }
    }

    return { movedDistance, rotatedCamera: rotatedCam, horizSpeed };
  }

  private resolveCollisionsAndGates(
    colliders: readonly SimpleCollider[],
    state: GameSaveState
  ): void {
    this.position.x = THREE.MathUtils.clamp(
      this.position.x,
      -WORLD_HALF_EXTENT + 8,
      WORLD_HALF_EXTENT - 8
    );
    this.position.z = THREE.MathUtils.clamp(
      this.position.z,
      -WORLD_HALF_EXTENT + 8,
      WORLD_HALF_EXTENT - 8
    );

    const playerRadius = 0.75;
    for (const col of colliders) {
      const dx = this.position.x - col.x;
      const dz = this.position.z - col.z;
      const dist = Math.hypot(dx, dz);
      const minDist = col.radius + playerRadius;
      if (dist < minDist && dist > 0.0001) {
        this.position.x = col.x + (dx / dist) * minDist;
        this.position.z = col.z + (dz / dist) * minDist;
      }
    }

    // 1. Sound Core Inner Sanctuary Gate
    const missingForCore = getMissingOuterRegionsForCore({
      learnedMelodies: state.learnedMelodies,
      restoredConduits: state.restoredConduits,
      soundCoreCompleted: state.soundCoreCompleted,
    });
    if (missingForCore.length > 0) {
      const coreCenter = REGIONS.sound_core.center;
      const dx = this.position.x - coreCenter.x;
      const dz = this.position.z - coreCenter.z;
      const d = Math.hypot(dx, dz);
      const sealRadius = 35;
      if (d < sealRadius && d > 0.001) {
        this.position.x = coreCenter.x + (dx / d) * sealRadius;
        this.position.z = coreCenter.z + (dz / d) * sealRadius;
        this.emitBoundaryOnce(
          `The Sound Core’s harmonic seal hums gently—restore ${missingForCore
            .map((r) => REGIONS[r].name)
            .join(', ')} first.`
        );
      }
    }

    // 2. Post-Core Horizon Gates
    if (!state.soundCoreCompleted) {
      const dunes = REGIONS.amber_dunes.center;
      const dDx = this.position.x - dunes.x;
      const dDz = this.position.z - dunes.z;
      const dDist = Math.hypot(dDx, dDz);
      if (dDist < 106 && dDist > 0.001) {
        this.position.x = dunes.x + (dDx / dDist) * 106;
        this.position.z = dunes.z + (dDz / dDist) * 106;
        this.emitBoundaryOnce(
          'A shimmering Mirage Sand-Veil cradles the Amber Dunes. Awaken Harmony at the Sound Core to part the eastern veil.'
        );
      }

      const astral = REGIONS.astral_observatory.center;
      const aDx = this.position.x - astral.x;
      const aDz = this.position.z - astral.z;
      const aDist = Math.hypot(aDx, aDz);
      if (aDist < 104 && aDist > 0.001) {
        this.position.x = astral.x + (aDx / aDist) * 104;
        this.position.z = astral.z + (aDz / aDist) * 104;
        this.emitBoundaryOnce(
          'Starlight mist swirls where the Observatory stairway once stood. Restore the Sound Core to form the ascent.'
        );
      }
    }
  }

  private emitBoundaryOnce(message: string): void {
    if (this.boundaryNoticeCooldown <= 0) {
      this.boundaryNoticeCooldown = 3.5;
      this.callbacks.onBoundaryNotice(message);
    }
  }
}
