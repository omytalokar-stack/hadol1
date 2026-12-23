import { describe, expect, it, vi } from 'vitest';
import { Controls } from './Controls.js';

describe('mobile fire joystick', () => {
  it('moves the aim with the drag, clamps the stick, then resets on release', () => {
    const knob = { style: { transform: '' } };
    vi.stubGlobal('document', {
      querySelector: () => knob,
    });
    const controls = {
      fireStickPointer: null,
      fireStickOrigin: { set(x, y) { this.x = x; this.y = y; } },
      fireStickLast: { set(x, y) { this.x = x; this.y = y; } },
      touchSettings: { lookSensitivity: 1, invertLook: false },
      yaw: 0,
      pitch: 0,
      startFireStick: Controls.prototype.startFireStick,
      moveFireStick: Controls.prototype.moveFireStick,
      resetFireStick: Controls.prototype.resetFireStick,
    };

    try {
      controls.startFireStick({ pointerId: 7, clientX: 100, clientY: 100 });
      controls.moveFireStick({ pointerId: 7, clientX: 140, clientY: 120 });

      expect(controls.yaw).toBeCloseTo(-0.24);
      expect(controls.pitch).toBeCloseTo(-0.12);
      const [, knobX, knobY] = knob.style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/);
      expect(Number(knobX)).toBeCloseTo(26.83, 1);
      expect(Number(knobY)).toBeCloseTo(13.42, 1);

      controls.resetFireStick({ pointerId: 8 });
      expect(controls.fireStickPointer).toBe(7);
      controls.resetFireStick({ pointerId: 7 });
      expect(controls.fireStickPointer).toBeNull();
      expect(knob.style.transform).toBe('translate(0, 0)');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
