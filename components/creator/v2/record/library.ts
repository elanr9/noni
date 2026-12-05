// The camera roll from the camera: the newest item as the tile in the bottom
// left corner, and one trip to the phone's own picker for videos or photos.
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library/legacy';

/** Most items one trip brings in. */
const MAX_PICK = 35;

/** The newest photo or video, when the phone already lets Noni see them. Never asks. */
export async function latestLibraryThumb(): Promise<string | null> {
  try {
    const perm = await MediaLibrary.getPermissionsAsync();
    if (!perm.granted) return null;
    const page = await MediaLibrary.getAssetsAsync({ first: 1, mediaType: ['photo', 'video'], sortBy: [MediaLibrary.SortBy.creationTime] });
    return page.assets[0]?.uri ?? null;
  } catch {
    return null;
  }
}

export type LibraryPick = { videos: ImagePicker.ImagePickerAsset[]; photos: ImagePicker.ImagePickerAsset[] } | { denied: true; settings: boolean } | null;

export async function pickFromCameraRoll(): Promise<LibraryPick> {
  const perm = await ImagePicker.getMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    const asked = perm.canAskAgain ? await ImagePicker.requestMediaLibraryPermissionsAsync() : perm;
    if (!asked.granted && asked.accessPrivileges !== 'limited') return { denied: true, settings: !asked.canAskAgain };
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    quality: 1,
    exif: false,
    // 1080p H.264 instead of the untouched original: an iPhone's 4K HDR HEVC file posts washed out.
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1920x1080,
    allowsMultipleSelection: true,
    selectionLimit: MAX_PICK,
    orderedSelection: true,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return { videos: result.assets.filter((a) => a.type === 'video'), photos: result.assets.filter((a) => a.type !== 'video') };
}
