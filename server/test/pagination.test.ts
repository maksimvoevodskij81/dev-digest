import { describe, it, expect } from 'vitest';
import { parsePage } from '../src/platform/pagination.js';

describe('parsePage', () => {
  it('parses page and limit', () => {
    expect(parsePage({ page: '2', limit: '10' })).toEqual({ page: 2, limit: 10, offset: 10 });
  });
});
