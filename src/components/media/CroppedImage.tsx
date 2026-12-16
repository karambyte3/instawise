import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { imageLayoutForCrop } from '@/domain/crop';
import type { AssetSource, CropRect } from '@/domain/types';
import { imageSource } from '@/media/resolveSource';

interface CroppedImageProps {
  source: AssetSource | undefined;
  /** Normalised rectangle of the full image to show in the frame. */
  rect: CropRect;
  width: number;
  height: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Shows exactly `rect` of an image inside a width×height frame, without touching the file
 * (non-destructive crop, SPECS §5). Used for grid thumbnails, feed preview and crop editors.
 */
export function CroppedImage({ source, rect, width, height, style }: CroppedImageProps) {
  const layout = imageLayoutForCrop(rect, { width, height });
  return (
    <View style={[{ width, height, overflow: 'hidden' }, style]}>
      <Image
        source={imageSource(source)}
        style={[styles.image, layout]}
        contentFit="fill"
        transition={0}
        recyclingKey={typeof source === 'string' ? source : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  image: { position: 'absolute' },
});
