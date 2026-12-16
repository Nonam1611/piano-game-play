import React, { useEffect, useRef } from 'react';
import {
  GamePhase,
  JudgmentFeedback,
  KeyboardRangeId,
  KeyMapping,
  NoteEvent,
} from '../types/piano';
import { formatKeyCodeLabel, getKeyboardLayout } from '../utils/musicTheory';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FallingNotesCanvasProps {
  rangeId: KeyboardRangeId;
  notes: NoteEvent[];
  currentTimeRef: React.MutableRefObject<number>;
  phase: GamePhase;
  activeKeys: Set<number>;
  judgments: JudgmentFeedback[];
  keyMapping: KeyMapping;
  showKeyLabels: boolean;
  lookAheadSec?: number;
}

export const FallingNotesCanvas: React.FC<FallingNotesCanvasProps> = ({
  rangeId,
  notes,
  currentTimeRef,
  phase,
  activeKeys,
  judgments,
  keyMapping,
  showKeyLabels,
  lookAheadSec = 2.4,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const spawnedHitIdsRef = useRef<Set<string>>(new Set());

  const layoutPropRef = useRef(getKeyboardLayout(rangeId));
  layoutPropRef.current = getKeyboardLayout(rangeId);

  const notesPropRef = useRef(notes);
  notesPropRef.current = notes;

  const phasePropRef = useRef(phase);
  phasePropRef.current = phase;

  const activeKeysPropRef = useRef(activeKeys);
  activeKeysPropRef.current = activeKeys;

  const judgmentsPropRef = useRef(judgments);
  judgmentsPropRef.current = judgments;

  const keyMappingPropRef = useRef(keyMapping);
  keyMappingPropRef.current = keyMapping;

  const showKeyLabelsPropRef = useRef(showKeyLabels);
  showKeyLabelsPropRef.current = showKeyLabels;

  const lookAheadPropRef = useRef(lookAheadSec);
  lookAheadPropRef.current = lookAheadSec;

  useEffect(() => {
    spawnedHitIdsRef.current.clear();
    particlesRef.current = [];
  }, [notes]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let width = container.clientWidth;
    let height = container.clientHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const applySize = (w: number, h: number) => {
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(w * nextDpr));
      const targetH = Math.max(1, Math.floor(h * nextDpr));
      width = w;
      height = h;
      dpr = nextDpr;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    applySize(width, height);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        if (cr.width > 0 && cr.height > 0) {
          applySize(cr.width, cr.height);
        }
      }
    });
    ro.observe(container);

    let rafId = 0;
    let lastTs = performance.now();

    const render = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;

      const ctx = canvas.getContext('2d');
      if (ctx && width > 0 && height > 0) {
        const layout = layoutPropRef.current;
        const whiteCount = layout.whiteKeys.length;
        const keyByPitch = layout.keyByPitch;
        const currentNotes = notesPropRef.current;
        const currentPhase = phasePropRef.current;
        const currentActiveKeys = activeKeysPropRef.current;
        const currentJudgments = judgmentsPropRef.current;
        const mapping = keyMappingPropRef.current;
        const showLabels = showKeyLabelsPropRef.current;
        const lookAhead = lookAheadPropRef.current;

        ctx.save();
        ctx.scale(dpr, dpr);

        const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
        bgGrad.addColorStop(0, '#07090F');
        bgGrad.addColorStop(0.75, '#0C101B');
        bgGrad.addColorStop(1, '#121827');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        const hitLineY = height - 8;
        const pxPerSec = hitLineY / lookAhead;
        const nowTime = currentTimeRef.current;

        // Vertical lane guides (violet dividers at every C octave boundary)
        ctx.lineWidth = 1;
        for (let i = 0; i <= whiteCount; i++) {
          const x = Math.round((i / whiteCount) * width) + 0.5;
          ctx.strokeStyle = i % 7 === 0 ? 'rgba(139,92,246,0.22)' : 'rgba(255,255,255,0.04)';
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, hitLineY);
          ctx.stroke();
        }

        // Beat grid lines
        if (currentPhase === 'playing' || currentPhase === 'paused') {
          const gridStepSec = 0.5;
          const firstGrid = Math.ceil(nowTime / gridStepSec) * gridStepSec;
          for (let t = firstGrid; t < nowTime + lookAhead; t += gridStepSec) {
            const y = hitLineY - (t - nowTime) * pxPerSec;
            ctx.strokeStyle = 'rgba(255,255,255,0.03)';
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          }
        }

        // Active pressed key light beams
        currentActiveKeys.forEach((pitch) => {
          const key = keyByPitch.get(pitch);
          if (!key) return;
          const x = (key.xPercent / 100) * width;
          const w = (key.widthPercent / 100) * width;
          const beamGrad = ctx.createLinearGradient(0, hitLineY - 180, 0, hitLineY);
          beamGrad.addColorStop(0, 'rgba(139, 92, 246, 0)');
          beamGrad.addColorStop(
            1,
            key.isBlack ? 'rgba(6, 182, 212, 0.25)' : 'rgba(139, 92, 246, 0.24)'
          );
          ctx.fillStyle = beamGrad;
          ctx.fillRect(x, hitLineY - 180, w, 180);
        });

        // Falling Notes
        for (let i = 0; i < currentNotes.length; i++) {
          const note = currentNotes[i];
          const timeToHit = note.startTime - nowTime;
          const noteBottomY = hitLineY - timeToHit * pxPerSec;
          const noteHeight = Math.max(22, note.duration * pxPerSec);
          const noteTopY = noteBottomY - noteHeight;

          if (noteBottomY < -20 || noteTopY > height + 30) continue;

          const key = keyByPitch.get(note.pitch);
          if (!key) continue;

          if (note.hit && !spawnedHitIdsRef.current.has(note.id)) {
            spawnedHitIdsRef.current.add(note.id);
            const cx = ((key.xPercent + key.widthPercent / 2) / 100) * width;
            const color =
              note.judgment === 'perfect'
                ? '#10B981'
                : note.judgment === 'good'
                ? '#06B6D4'
                : '#8B5CF6';
            for (let p = 0; p < 12; p++) {
              const angle = -Math.PI * Math.random();
              const speed = 70 + Math.random() * 140;
              particlesRef.current.push({
                x: cx + (Math.random() - 0.5) * 14,
                y: hitLineY - 2,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 20,
                life: 0,
                maxLife: 0.42 + Math.random() * 0.22,
                color,
                size: 2 + Math.random() * 2.5,
              });
            }
          }

          const padX = key.isBlack ? 1.5 : 2.5;
          const x = (key.xPercent / 100) * width + padX;
          const w = Math.max(8, (key.widthPercent / 100) * width - padX * 2);
          const r = Math.min(6, w / 3, noteHeight / 3);
          const nearHit = Math.abs(timeToHit) < 0.16 && !note.hit && !note.missed;

          ctx.save();
          if (note.hit) ctx.globalAlpha = 0.2;
          else if (note.missed) ctx.globalAlpha = 0.28;

          const grad = ctx.createLinearGradient(x, noteTopY, x, noteBottomY);
          if (note.missed) {
            grad.addColorStop(0, '#64748B');
            grad.addColorStop(1, '#475569');
          } else if (note.hit) {
            grad.addColorStop(0, '#34D399');
            grad.addColorStop(1, '#059669');
          } else if (key.isBlack) {
            grad.addColorStop(0, nearHit ? '#67E8F9' : '#22D3EE');
            grad.addColorStop(1, '#0891B2');
          } else {
            grad.addColorStop(0, nearHit ? '#C4B5FD' : '#A78BFA');
            grad.addColorStop(1, '#6D28D9');
          }

          if (nearHit) {
            ctx.shadowColor = key.isBlack ? 'rgba(6,182,212,0.75)' : 'rgba(139,92,246,0.75)';
            ctx.shadowBlur = 14;
          }

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, noteTopY, w, noteHeight, r);
          ctx.fill();

          ctx.shadowBlur = 0;
          ctx.strokeStyle = note.missed
            ? 'rgba(244,63,94,0.5)'
            : 'rgba(255,255,255,0.3)';
          ctx.lineWidth = 1;
          ctx.stroke();

          if (!note.hit && noteHeight >= 22 && w >= 15) {
            ctx.fillStyle = note.missed ? '#E2E8F0' : key.isBlack ? '#090B12' : '#FFFFFF';
            ctx.font = `700 ${w < 24 ? 9 : 11}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            const shortcut = formatKeyCodeLabel(mapping[key.pitch] || '');
            const labelText = showLabels && shortcut ? shortcut : key.noteName;
            ctx.fillText(labelText, x + w / 2, noteBottomY - 4);
          }

          ctx.restore();
        }

        // Particles
        const nextParticles: Particle[] = [];
        for (const p of particlesRef.current) {
          p.life += dt;
          if (p.life < p.maxLife) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 260 * dt;
            const alpha = 1 - p.life / p.maxLife;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            nextParticles.push(p);
          }
        }
        particlesRef.current = nextParticles;

        // Judgement Line
        const lineGrad = ctx.createLinearGradient(0, hitLineY - 2, 0, hitLineY + 4);
        lineGrad.addColorStop(0, 'rgba(139, 92, 246, 0.25)');
        lineGrad.addColorStop(0.5, 'rgba(6, 182, 212, 0.95)');
        lineGrad.addColorStop(1, 'rgba(139, 92, 246, 0.15)');
        ctx.fillStyle = lineGrad;
        ctx.fillRect(0, hitLineY - 1, width, 3);

        // Floating judgments
        const nowPerf = performance.now();
        for (const j of currentJudgments) {
          const age = (nowPerf - j.createdAt) / 1000;
          if (age > 0.75) continue;
          const alpha = Math.max(0, 1 - age / 0.75);
          const jx = Math.max(48, Math.min(width - 48, (j.xPercent / 100) * width));
          const jy = hitLineY - 28 - age * 36;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle =
            j.tier === 'perfect'
              ? '#34D399'
              : j.tier === 'good'
              ? '#22D3EE'
              : j.tier === 'ok'
              ? '#FBBF24'
              : '#FB7185';
          const txt = j.points > 0 ? `${j.label} +${j.points}` : j.label;
          ctx.fillText(txt, jx, jy);
          ctx.restore();
        }

        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [currentTimeRef]);

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden select-none">
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
};
