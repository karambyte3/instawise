import type { MediaAsset } from '@/domain/types';

/** Placeholder images bundled with the app for the demo profile (manual mode). Key = `bundle:<key>`. */
export const bundledImages: Record<string, number> = {
  avatar: require('../../assets/mock/avatar.jpg'),
  m01: require('../../assets/mock/photo-01.jpg'),
  m02: require('../../assets/mock/photo-02.jpg'),
  m03: require('../../assets/mock/photo-03.jpg'),
  m04: require('../../assets/mock/photo-04.jpg'),
  m05: require('../../assets/mock/photo-05.jpg'),
  m06: require('../../assets/mock/photo-06.jpg'),
  m07: require('../../assets/mock/photo-07.jpg'),
  m08: require('../../assets/mock/photo-08.jpg'),
  m09: require('../../assets/mock/photo-09.jpg'),
  m10: require('../../assets/mock/photo-10.jpg'),
  m11: require('../../assets/mock/photo-11.jpg'),
  m12: require('../../assets/mock/photo-12.jpg'),
  m13: require('../../assets/mock/photo-13.jpg'),
  m14: require('../../assets/mock/photo-14.jpg'),
  m15: require('../../assets/mock/photo-15.jpg'),
  m16: require('../../assets/mock/photo-16.jpg'),
  m17: require('../../assets/mock/photo-17.jpg'),
  m18: require('../../assets/mock/photo-18.jpg'),
};

/** Generated placeholder landscapes (assets/mock), mixed ratios to exercise the 3:4 center crop. */
export const mockAssets: MediaAsset[] = [
  { id: 'avatar', kind: 'image', ref: 'bundle:avatar', width: 320, height: 320, mimeType: 'image/jpeg' },
  { id: 'm01', kind: 'image', ref: 'bundle:m01', width: 540, height: 675, mimeType: 'image/jpeg' },
  { id: 'm02', kind: 'image', ref: 'bundle:m02', width: 540, height: 540, mimeType: 'image/jpeg' },
  { id: 'm03', kind: 'image', ref: 'bundle:m03', width: 540, height: 283, mimeType: 'image/jpeg' },
  { id: 'm04', kind: 'image', ref: 'bundle:m04', width: 540, height: 720, mimeType: 'image/jpeg' },
  { id: 'm05', kind: 'image', ref: 'bundle:m05', width: 540, height: 675, mimeType: 'image/jpeg' },
  { id: 'm06', kind: 'image', ref: 'bundle:m06', width: 540, height: 540, mimeType: 'image/jpeg' },
  { id: 'm07', kind: 'image', ref: 'bundle:m07', width: 540, height: 675, mimeType: 'image/jpeg' },
  { id: 'm08', kind: 'image', ref: 'bundle:m08', width: 540, height: 540, mimeType: 'image/jpeg' },
  { id: 'm09', kind: 'image', ref: 'bundle:m09', width: 540, height: 283, mimeType: 'image/jpeg' },
  { id: 'm10', kind: 'image', ref: 'bundle:m10', width: 540, height: 720, mimeType: 'image/jpeg' },
  { id: 'm11', kind: 'image', ref: 'bundle:m11', width: 540, height: 675, mimeType: 'image/jpeg' },
  { id: 'm12', kind: 'image', ref: 'bundle:m12', width: 540, height: 540, mimeType: 'image/jpeg' },
  { id: 'm13', kind: 'image', ref: 'bundle:m13', width: 540, height: 675, mimeType: 'image/jpeg' },
  { id: 'm14', kind: 'image', ref: 'bundle:m14', width: 540, height: 540, mimeType: 'image/jpeg' },
  { id: 'm15', kind: 'image', ref: 'bundle:m15', width: 540, height: 283, mimeType: 'image/jpeg' },
  { id: 'm16', kind: 'image', ref: 'bundle:m16', width: 540, height: 720, mimeType: 'image/jpeg' },
  { id: 'm17', kind: 'image', ref: 'bundle:m17', width: 540, height: 675, mimeType: 'image/jpeg' },
  { id: 'm18', kind: 'image', ref: 'bundle:m18', width: 540, height: 540, mimeType: 'image/jpeg' },
];
