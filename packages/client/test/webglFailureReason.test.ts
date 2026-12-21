// A 3D switch just before the GPU drops the WebGL context makes three.js throw a bare TypeError; the fallback notice
// names the cause instead (wiz-war-nhll.4.5, found by the client chaos test).
import { describe, expect, it } from 'vitest';
import { webglFailureReason } from '../src/Board3D';

describe('webglFailureReason', () => {
  it('names a lost context for the TypeErrors three.js throws on one', () => {
    expect(webglFailureReason("Cannot read properties of null (reading 'precision')")).toBe('graphics context lost');
    expect(webglFailureReason("null is not an object (evaluating 'e.getShaderPrecisionFormat(e.VERTEX_SHADER,e.HIGH_FLOAT).precision')")).toBe('graphics context lost');
    expect(webglFailureReason('Error creating WebGL context.')).not.toBe('');
  });
  it('keeps other messages, and has one for an empty message', () => {
    expect(webglFailureReason('shader compile failed')).toBe('shader compile failed');
    expect(webglFailureReason('')).toBe('WebGL error');
  });
});
