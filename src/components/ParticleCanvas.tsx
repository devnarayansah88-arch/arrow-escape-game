import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { Direction } from '../game/types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'rect';
  rot: number;
  vrot: number;
}

export interface ParticleHandle {
  emitExit: (x: number, y: number, dir: Direction, color: string) => void;
  emitBlocked: (x: number, y: number, color: string) => void;
  emitConfetti: (palette?: string[]) => void;
}

export const ParticleCanvas = React.forwardRef<ParticleHandle>((_, ref) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  const startLoop = () => {
    if (rafRef.current !== null) return;
    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTimeRef.current) / 1000);
      lastTimeRef.current = now;

      const canvas = canvasRef.current;
      if (!canvas) {
        rafRef.current = null;
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafRef.current = null;
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const list = particlesRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          list.splice(i, 1);
          continue;
        }
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        p.alpha = 1 - p.life / p.maxLife;

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1);
        }
        ctx.restore();
      }

      if (list.length > 0) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const MAX_PARTICLES = 160;
  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const pushParticle = (p: Particle) => {
    const list = particlesRef.current;
    if (list.length >= MAX_PARTICLES) list.shift();
    list.push(p);
  };

  useImperativeHandle(ref, () => ({
    emitExit(x, y, dir, color) {
      if (prefersReducedMotion()) return;
      const dirAngle =
        dir === Direction.Up
          ? -Math.PI / 2
          : dir === Direction.Right
            ? 0
            : dir === Direction.Down
              ? Math.PI / 2
              : Math.PI;
      for (let i = 0; i < 12; i++) {
        const spread = (Math.random() - 0.5) * 1.1;
        const speed = 90 + Math.random() * 190;
        const angle = dirAngle + spread;
        pushParticle({
          x: x + (Math.random() - 0.5) * 10,
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2.5 + Math.random() * 3.5,
          color,
          alpha: 1,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.22,
          gravity: 120,
          shape: i % 3 === 0 ? 'rect' : 'circle',
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 8,
        });
      }
      startLoop();
    },
    emitBlocked(x, y, color) {
      if (prefersReducedMotion()) return;
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI * 2 * i) / 6 + Math.random() * 0.4;
        const speed = 40 + Math.random() * 75;
        pushParticle({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2 + Math.random() * 2.5,
          color,
          alpha: 1,
          life: 0,
          maxLife: 0.26 + Math.random() * 0.14,
          gravity: 0,
          shape: 'circle',
          rot: 0,
          vrot: 0,
        });
      }
      startLoop();
    },
    emitConfetti(palette) {
      if (prefersReducedMotion()) return;
      const colors =
        palette && palette.length > 0
          ? palette
          : ['#2563EB', '#0D9488', '#E11D48', '#F59E0B', '#8B5CF6', '#10B981'];
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = 0; i < 72; i++) {
        const fromLeft = i % 2 === 0;
        const x = fromLeft ? w * 0.18 + Math.random() * 40 : w * 0.82 - Math.random() * 40;
        const y = h * 0.55;
        const vx = (fromLeft ? 1 : -1) * (90 + Math.random() * 260);
        const vy = -(260 + Math.random() * 340);
        pushParticle({
          x,
          y,
          vx,
          vy,
          size: 4 + Math.random() * 4.5,
          color: colors[i % colors.length],
          alpha: 1,
          life: 0,
          maxLife: 1.15 + Math.random() * 0.8,
          gravity: 560,
          shape: i % 4 === 0 ? 'circle' : 'rect',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 12,
        });
      }
      startLoop();
    },
  }));

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-50"
      aria-hidden="true"
    />
  );
});

ParticleCanvas.displayName = 'ParticleCanvas';
