// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FortyMark } from '../../src/renderer/components/FortyMark';

describe('FortyMark', () => {
  it('draws the pixel F with its cursor at the requested size', () => {
    const { container } = render(<FortyMark size={51} />);
    const svg = screen.getByRole('img', { name: 'Forty' });
    expect(svg.getAttribute('height')).toBe('51');
    expect(svg.getAttribute('width')).toBe('46');
    expect(svg.getAttribute('viewBox')).toBe('0 0 92 102');
    expect(container.querySelectorAll('rect.forty-px')).toHaveLength(15);
    expect(container.querySelectorAll('rect.forty-cursor')).toHaveLength(1);
  });
});
