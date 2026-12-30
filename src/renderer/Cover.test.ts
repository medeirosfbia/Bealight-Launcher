import { describe, expect, it } from 'vitest';
import { resizedCoverUrl } from './Cover';

describe('cover resizing', () => {
  it('asks the Epic CDN for the displayed width', () => {
    expect(resizedCoverUrl('https://cdn1.epicgames.com/item/cover.jpg', 480)).toBe(
      'https://cdn1.epicgames.com/item/cover.jpg?w=480&resize=1&quality=high',
    );
  });

  it('leaves other hosts and invalid addresses untouched', () => {
    expect(resizedCoverUrl('https://example.test/cover.jpg', 480)).toBeNull();
    expect(resizedCoverUrl('not a url', 480)).toBeNull();
  });
});
