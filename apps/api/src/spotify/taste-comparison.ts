import type { TasteQueryDto } from './spotify.dto';

type RankedItem = {
  spotifyId: string;
  name: string;
  rank: number;
};

type SavedTasteProfile = {
  timeRange: TasteQueryDto['timeRange'];
  artists: readonly RankedItem[];
  tracks: readonly RankedItem[];
};

function findSharedItems(
  first: readonly RankedItem[],
  second: readonly RankedItem[],
) {
  const remainingIds = new Set(second.map((item) => item.spotifyId));

  return first
    .filter((item) => remainingIds.delete(item.spotifyId))
    .map(({ spotifyId, name }) => ({ spotifyId, name }));
}

export function compareTasteProfiles(
  first: SavedTasteProfile,
  second: SavedTasteProfile,
) {
  if (first.timeRange !== second.timeRange) {
    throw new RangeError('Taste profiles must use the same time range.');
  }

  const sharedArtists = findSharedItems(first.artists, second.artists);
  const sharedTracks = findSharedItems(first.tracks, second.tracks);

  return {
    timeRange: first.timeRange,
    sharedArtists,
    sharedTracks,
    sharedArtistCount: sharedArtists.length,
    sharedTrackCount: sharedTracks.length,
  };
}