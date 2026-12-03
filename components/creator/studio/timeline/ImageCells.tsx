// Image cells are not in the native composition: for the block under the
// playhead, draw each image asset into its cell rect over the player. A
// picture with no file on this phone (a brand library still Auto edit placed)
// is shown from storage, the same way overlay pictures are.
import type { JSX } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { assetById, blockAt, type MediaAsset, type VideoDocument } from '../../../../lib/edit-document';
import { useStudioStore } from '../../../../lib/studio-store';
import { useOverlayImage } from '../overlays/useOverlayImage';
import { cellRect } from './geometry';
import { editor } from '../../../../theme/v2';

function CellImage({ asset, style }: { asset: MediaAsset; style: object }): JSX.Element | null {
  const { uri } = useOverlayImage(asset);
  if (!uri) return null;
  return <Image source={{ uri }} resizeMode="cover" fadeDuration={0} style={[StyleSheet.absoluteFill, style]} />;
}

export function ImageCells(props: {
  doc: VideoDocument;
  stageWidth: number;
  stageHeight: number;
}): JSX.Element | null {
  const { doc, stageWidth, stageHeight } = props;
  const blockId = useStudioStore((s) => blockAt(doc, s.playheadMs)?.block.id ?? null);
  const block = blockId ? doc.blocks.find((b) => b.id === blockId) : undefined;
  if (!block) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {block.cells.map((cell, index) => {
        const asset = assetById(doc, cell.assetId);
        if (asset?.kind !== 'image' || (!asset.localUri && !asset.storagePath)) return null;
        const rect = cellRect(block.layout, index, stageWidth, stageHeight);
        const crop = cell.crop ?? { scale: 1, x: 0, y: 0 };
        return (
          <View
            key={cell.id}
            style={{
              position: 'absolute',
              left: rect.x,
              top: rect.y,
              width: rect.width,
              height: rect.height,
              overflow: 'hidden',
              backgroundColor: editor.black,
            }}
          >
            <CellImage
              asset={asset}
              style={{
                transform: [{ translateX: crop.x * rect.width }, { translateY: crop.y * rect.height }, { scale: crop.scale }],
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
