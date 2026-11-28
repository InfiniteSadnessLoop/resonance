import { compareTasteProfiles } from './taste-comparison';

const first = {
  timeRange: 'medium_term' as const,
  artists: [{ spotifyId: 'artist-1', name: 'Artist One', rank: 1 }],
  tracks: [{ spotifyId: 'track-1', name: 'Song One', rank: 1 }],
};

describe('compareTasteProfiles', () => {
  it('matches Spotify IDs even when names or ranks differ', () => {
    const second = {
      ...first,
      artists: [{ spotifyId: 'artist-1', name: 'Updated Name', rank: 2 }],
    };

    expect(compareTasteProfiles(first, second)).toEqual({
      timeRange: 'medium_term',
      sharedArtists: [{ spotifyId: 'artist-1', name: 'Artist One' }],
      sharedTracks: [{ spotifyId: 'track-1', name: 'Song One' }],
      sharedArtistCount: 1,
      sharedTrackCount: 1,
    });
  });

  it('returns no overlap when identical names have different IDs', () => {
    const second = {
      ...first,
      artists: [{ spotifyId: 'artist-2', name: 'Artist One', rank: 1 }],
      tracks: [{ spotifyId: 'track-2', name: 'Song One', rank: 1 }],
    };

    expect(compareTasteProfiles(first, second)).toMatchObject({
      sharedArtists: [],
      sharedTracks: [],
      sharedArtistCount: 0,
      sharedTrackCount: 0,
    });
  });

  it('handles an empty profile', () => {
    const second = { ...first, artists: [], tracks: [] };

    expect(compareTasteProfiles(first, second)).toMatchObject({
      sharedArtists: [],
      sharedTracks: [],
      sharedArtistCount: 0,
      sharedTrackCount: 0,
    });
  });

  it('rejects different time ranges', () => {
    expect(() =>
      compareTasteProfiles(first, { ...first, timeRange: 'short_term' }),
    ).toThrow(RangeError);
  });
});