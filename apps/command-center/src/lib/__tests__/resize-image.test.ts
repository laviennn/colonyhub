import { describe, expect, it } from 'vitest';
import { fitWithin, jpegName } from '@/lib/resize-image';

describe('fitWithin', () => {
  it.each([
    [4032, 3024, 2000, 1500],
    [3024, 4032, 1500, 2000],
    [2000, 1000, 2000, 1000],
    [640, 480, 640, 480],
    [20_000, 3, 2000, 1],
  ])('makes %i x %i into %i x %i', (width, height, newWidth, newHeight) => {
    expect(fitWithin(width, height, 2000)).toEqual({ width: newWidth, height: newHeight });
  });
});

it.each([
  ['struk.png', 'struk.jpg'],
  ['struk.makan.JPEG', 'struk.makan.jpg'],
  ['IMG_0001', 'IMG_0001.jpg'],
])('names the JPEG made from %s %s', (name, expected) => {
  expect(jpegName(name)).toBe(expected);
});
