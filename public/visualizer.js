// Full-screen Three.js 3D Neon Tunnel Visualizer for Helium · 3D Composer Studio
// Inspired by the projected room visuals in helium-disco-demo.md:
// - Concentric glowing neon rings racing forward with the beat
// - Rhythm-game highway lane of cyan blocks driven by live MIDI note triggers
// - Floating holographic slabs, melody waveform dashes/ovals, gold discs, white block clusters, and pulsing core

import * as THREE from '/vendor/three.module.js';

const PALETTES = {
  magenta_cyan: {
    bg: 0x05020f,
    fog: 0x070316,
    ringA: 0xff2bd6,
    ringB: 0x3b82ff,
    highway: 0x00f0ff,
    slab: 0xa855f7,
    core: 0xff66f0,
  },
  disco_gold: {
    bg: 0x070312,
    fog: 0x090418,
    ringA: 0xff2bb5,
    ringB: 0x38bdf8,
    highway: 0x00f7ff,
    slab: 0xffd166,
    core: 0xffe066,
  },
  purple_blue: {
    bg: 0x040312,
    fog: 0x06051c,
    ringA: 0x8b5cf6,
    ringB: 0x2563eb,
    highway: 0x38bdf8,
    slab: 0xc084fc,
    core: 0x818cf8,
  },
  neon_emerald: {
    bg: 0x020d0c,
    fog: 0x041614,
    ringA: 0x10b981,
    ringB: 0x06b6d4,
    highway: 0x34d399,
    slab: 0x22d3ee,
    core: 0x6ee7b7,
  },
};

export class StudioVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTES.magenta_cyan.bg);
    this.scene.fog = new THREE.FogExp2(PALETTES.magenta_cyan.fog, 0.0155);

    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 220);
    this.camera.position.set(0, 1.35, 9.5);

    // Lighting
    this.ambientLight = new THREE.AmbientLight(0x8866ff, 0.8);
    this.scene.add(this.ambientLight);
    this.pointLightA = new THREE.PointLight(0xff2bd6, 45, 70);
    this.pointLightA.position.set(-8, 6, -10);
    this.scene.add(this.pointLightA);
    this.pointLightB = new THREE.PointLight(0x00f0ff, 45, 70);
    this.pointLightB.position.set(8, -2, -24);
    this.scene.add(this.pointLightB);

    this.visualState = {
      palette: 'magenta_cyan',
      intensity: 0.7,
      showGoldDiscs: false,
      showBlockClusters: false,
      tunnelSpeed: 1.0,
      coreGlow: 0.65,
    };

    this.targetPalette = PALETTES.magenta_cyan;
    this.currentRingA = new THREE.Color(PALETTES.magenta_cyan.ringA);
    this.currentRingB = new THREE.Color(PALETTES.magenta_cyan.ringB);
    this.currentHighway = new THREE.Color(PALETTES.magenta_cyan.highway);

    this.rings = [];
    this.slabs = [];
    this.goldDiscs = [];
    this.blockClusters = [];
    this.waveDashes = [];
    this.highwayBlocks = [];
    this.starfield = null;
    this.coreGroup = null;

    this._buildTunnelRings();
    this._buildHighwayRails();
    this._buildFloatingSlabs();
    this._buildWaveformDashes();
    this._buildGoldDiscs();
    this._buildBlockClusters();
    this._buildBrightCore();
    this._buildStarfield();

    this.clock = new THREE.Clock();
    this._onResize = () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', this._onResize);
  }

  _buildTunnelRings() {
    const count = 28;
    const spacing = 4.2;
    const geo = new THREE.TorusGeometry(8.2, 0.085, 12, 72);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xff2bd6 : 0x3b82ff,
        transparent: true,
        opacity: 0.72,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.z = -i * spacing;
      mesh.userData = { index: i, baseScale: 1 + (i % 3) * 0.03 };
      this.scene.add(mesh);
      this.rings.push(mesh);
    }
    this.ringSpan = count * spacing;
  }

  _buildHighwayRails() {
    // Receding glowing cyan lane rails
    const railGeo = new THREE.BoxGeometry(0.08, 0.04, 130);
    const railMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.45,
    });
    [-3.6, -1.8, 0, 1.8, 3.6].forEach((x) => {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(x, -2.55, -55);
      this.scene.add(rail);
    });
  }

  _buildFloatingSlabs() {
    const geo = new THREE.BoxGeometry(2.6, 0.16, 4.4);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xa855f7,
        emissive: 0x4c1d95,
        emissiveIntensity: 0.7,
        roughness: 0.25,
        metalness: 0.65,
        transparent: true,
        opacity: 0.75,
      });
      const slab = new THREE.Mesh(geo, mat);
      const side = i % 2 === 0 ? -1 : 1;
      slab.position.set(
        side * (5.2 + (i % 3) * 1.4),
        -1.5 + ((i * 1.7) % 6.2),
        -i * 6.5 - 6,
      );
      slab.rotation.z = side * 0.22;
      slab.userData = { side, phase: i * 0.7 };
      this.scene.add(slab);
      this.slabs.push(slab);
    }
  }

  _buildWaveformDashes() {
    // Short glowing dashes and ovals hovering like a melody ribbon inside the tunnel
    const count = 32;
    const geo = new THREE.CapsuleGeometry(0.08, 0.42, 4, 8);
    geo.rotateZ(Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x00f7ff : 0xff5ce6,
        transparent: true,
        opacity: 0.85,
      });
      const dash = new THREE.Mesh(geo, mat);
      const x = ((i / (count - 1)) - 0.5) * 11.5;
      dash.position.set(x, 2.2, -16 - Math.sin(i * 0.4) * 3.5);
      dash.userData = { baseX: x, idx: i };
      this.scene.add(dash);
      this.waveDashes.push(dash);
    }
  }

  _buildGoldDiscs() {
    const geo = new THREE.CylinderGeometry(1.15, 1.15, 0.1, 32);
    geo.rotateX(Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xd97706,
        emissiveIntensity: 0.9,
        metalness: 0.9,
        roughness: 0.15,
        transparent: true,
        opacity: 0.0,
      });
      const disc = new THREE.Mesh(geo, mat);
      const angle = (i / 14) * Math.PI * 2;
      disc.position.set(Math.cos(angle) * 5.6, Math.sin(angle) * 4.2 + 0.5, -18 - i * 6.5);
      disc.userData = { angle, radius: 5.2 + (i % 3) * 0.8, speed: 0.4 + (i % 4) * 0.15 };
      this.scene.add(disc);
      this.goldDiscs.push(disc);
    }
  }

  _buildBlockClusters() {
    const geo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xbae6fd,
        emissiveIntensity: 0.85,
        roughness: 0.2,
        transparent: true,
        opacity: 0.0,
      });
      const cube = new THREE.Mesh(geo, mat);
      const angle = (i / 36) * Math.PI * 4;
      const r = 3.2 + (i % 5) * 0.95;
      cube.position.set(Math.cos(angle) * r, Math.sin(angle) * r + 0.5, -14 - i * 2.8);
      cube.userData = { angle, r, rotSpeed: 0.6 + (i % 4) * 0.35 };
      this.scene.add(cube);
      this.blockClusters.push(cube);
    }
  }

  _buildBrightCore() {
    this.coreGroup = new THREE.Group();
    this.coreGroup.position.set(0, 0.4, -78);

    const sphereGeo = new THREE.SphereGeometry(2.8, 28, 28);
    const sphereMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    });
    this.coreSphere = new THREE.Mesh(sphereGeo, sphereMat);
    this.coreGroup.add(this.coreSphere);

    const haloGeo = new THREE.TorusGeometry(4.5, 0.22, 16, 64);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xff66f0,
      transparent: true,
      opacity: 0.72,
    });
    this.coreHalo = new THREE.Mesh(haloGeo, haloMat);
    this.coreGroup.add(this.coreHalo);

    this.scene.add(this.coreGroup);
  }

  _buildStarfield() {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 42;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 32;
      positions[i * 3 + 2] = -Math.random() * 120;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x93c5fd,
      size: 0.14,
      transparent: true,
      opacity: 0.65,
    });
    this.starfield = new THREE.Points(geo, mat);
    this.scene.add(this.starfield);
  }

  updateVisualState(visuals) {
    if (!visuals) return;
    this.visualState = { ...this.visualState, ...visuals };
    this.targetPalette = PALETTES[this.visualState.palette] || PALETTES.magenta_cyan;
  }

  spawnNoteBlock(track, note) {
    // Map track role and pitch onto the receding rhythm-game cyan highway lane
    const role = track?.role || 'harmony';
    const midi = note?.midi ?? 62;
    const normPitch = Math.max(0, Math.min(1, (midi - 36) / 52));

    let x = (normPitch - 0.5) * 6.4;
    let y = -2.25;
    let w = 0.85;
    let h = 0.34;
    let d = Math.max(0.7, (note?.durationBeats || 0.25) * 2.2);
    let color = this.currentHighway.getHex();

    if (role === 'drums') {
      if (midi === 36) {
        // Kick flashes the tunnel lane center
        x = 0;
        w = 3.2;
        h = 0.16;
        d = 0.9;
        color = this.targetPalette.ringA;
      } else {
        x = midi === 46 ? 3.1 : -3.1;
        w = 0.55;
        h = 0.22;
        d = 0.5;
        color = 0xffffff;
      }
    } else if (role === 'bass') {
      x = ((midi % 5) - 2) * 1.1;
      y = -2.32;
      w = 1.35;
      h = 0.42;
      color = 0xff2bd6;
    } else if (role === 'arp') {
      y = -0.3 + normPitch * 2.4;
      w = 0.45;
      h = 0.45;
      d = 0.45;
      color = 0xffe066;
    } else if (role === 'lead') {
      y = 0.6 + normPitch * 2.2;
      w = 0.68;
      h = 0.32;
      d = Math.max(1.2, (note?.durationBeats || 0.5) * 2.8);
      color = 0x00ffea;
    }

    const geo = new THREE.BoxGeometry(w, h, d);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
    });
    const block = new THREE.Mesh(geo, mat);
    block.position.set(x, y, -74);
    this.scene.add(block);
    this.highwayBlocks.push(block);

    // Cap active blocks for silky 60fps
    if (this.highwayBlocks.length > 90) {
      const oldest = this.highwayBlocks.shift();
      this.scene.remove(oldest);
      oldest.geometry.dispose();
      oldest.material.dispose();
    }
  }

  render(metrics) {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const bass = metrics?.bass || 0;
    const mid = metrics?.mid || 0;
    const high = metrics?.high || 0;
    const beatPulse = Math.pow(1 - (metrics?.beatPhase || 0), 3);

    // Smooth palette transitions
    this.currentRingA.lerp(new THREE.Color(this.targetPalette.ringA), dt * 2.5);
    this.currentRingB.lerp(new THREE.Color(this.targetPalette.ringB), dt * 2.5);
    this.currentHighway.lerp(new THREE.Color(this.targetPalette.highway), dt * 2.5);
    this.scene.background.lerp(new THREE.Color(this.targetPalette.bg), dt * 2.0);
    this.scene.fog.color.lerp(new THREE.Color(this.targetPalette.fog), dt * 2.0);

    const speed = (16 + bass * 14) * (this.visualState.tunnelSpeed || 1.0);

    // Subtle floating camera sway
    this.camera.position.x = Math.sin(t * 0.42) * 0.65;
    this.camera.position.y = 1.35 + Math.cos(t * 0.65) * 0.28 + bass * 0.25;
    this.camera.lookAt(0, 0.15, -35);

    // Tunnel rings rushing forward
    for (const ring of this.rings) {
      ring.position.z += speed * dt;
      if (ring.position.z > 10) {
        ring.position.z -= this.ringSpan;
      }
      const idx = ring.userData.index;
      ring.material.color.copy(idx % 2 === 0 ? this.currentRingA : this.currentRingB);
      const s = ring.userData.baseScale + bass * 0.18 + beatPulse * 0.06;
      ring.scale.set(s, s, 1);
      ring.rotation.z = t * 0.15 * (idx % 2 === 0 ? 1 : -1);
    }

    // Receding MIDI note highway blocks
    for (let i = this.highwayBlocks.length - 1; i >= 0; i--) {
      const b = this.highwayBlocks[i];
      b.position.z += (speed * 1.45) * dt;
      if (b.position.z > 12) {
        this.scene.remove(b);
        b.geometry.dispose();
        b.material.dispose();
        this.highwayBlocks.splice(i, 1);
      }
    }

    // Floating side slabs
    for (const slab of this.slabs) {
      slab.position.z += speed * 0.72 * dt;
      if (slab.position.z > 10) slab.position.z -= 118;
      slab.position.y += Math.sin(t * 1.3 + slab.userData.phase) * 0.008;
      slab.material.color.lerp(new THREE.Color(this.targetPalette.slab), dt * 2);
      slab.material.emissiveIntensity = 0.5 + mid * 1.4;
    }

    // Melody waveform dashes
    const wf = metrics?.waveform;
    for (const dash of this.waveDashes) {
      const idx = dash.userData.idx;
      const sample = wf ? (wf[(idx * 3) % wf.length] - 128) / 128 : Math.sin(t * 3 + idx * 0.4) * 0.18;
      dash.position.y = 2.0 + sample * 2.6 + Math.sin(t * 2.2 + idx * 0.3) * 0.22;
      const sc = 0.8 + Math.abs(sample) * 1.6 + high * 0.8;
      dash.scale.set(sc, 0.85 + high * 0.7, 1);
      dash.material.color.copy(idx % 2 === 0 ? this.currentHighway : this.currentRingA);
    }

    // Gold discs (disco / climax layer)
    const targetGoldOpacity = this.visualState.showGoldDiscs ? 0.92 : 0.0;
    for (const disc of this.goldDiscs) {
      disc.material.opacity += (targetGoldOpacity - disc.material.opacity) * dt * 2.2;
      if (disc.material.opacity > 0.01) {
        disc.position.z += speed * 0.55 * dt;
        if (disc.position.z > 9) disc.position.z -= 94;
        disc.rotation.y += dt * (1.2 + high * 2.5);
        disc.rotation.z += dt * 0.5;
        const a = disc.userData.angle + t * disc.userData.speed * 0.35;
        disc.position.x = Math.cos(a) * disc.userData.radius;
        disc.position.y = Math.sin(a) * (disc.userData.radius * 0.68) + 0.4;
      }
    }

    // White block clusters
    const targetClusterOpacity = this.visualState.showBlockClusters ? 0.88 : 0.0;
    for (const cube of this.blockClusters) {
      cube.material.opacity += (targetClusterOpacity - cube.material.opacity) * dt * 2.2;
      if (cube.material.opacity > 0.01) {
        cube.position.z += speed * 0.65 * dt;
        if (cube.position.z > 10) cube.position.z -= 104;
        cube.rotation.x += dt * cube.userData.rotSpeed;
        cube.rotation.y += dt * cube.userData.rotSpeed * 0.8;
        const scale = 0.75 + high * 1.1;
        cube.scale.setScalar(scale);
      }
    }

    // Bright pulsing core at tunnel vanishing point
    const coreScale = (0.9 + bass * 0.85 + beatPulse * 0.35) * (0.65 + (this.visualState.coreGlow || 0.6) * 0.6);
    this.coreSphere.scale.setScalar(coreScale);
    this.coreHalo.scale.setScalar(coreScale * 1.12);
    this.coreHalo.rotation.z = t * 0.8;
    this.coreHalo.material.color.lerp(new THREE.Color(this.targetPalette.core), dt * 2.5);

    // Subtle starfield drift
    if (this.starfield) {
      this.starfield.rotation.z = t * 0.03;
    }

    this.pointLightA.color.copy(this.currentRingA);
    this.pointLightB.color.copy(this.currentHighway);

    this.renderer.render(this.scene, this.camera);
  }
}
