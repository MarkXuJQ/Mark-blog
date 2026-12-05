/**
 * Country centroids for the dotted world map.
 *
 * The map asset is a fixed 150x64 dot grid (see assets/travel). Coordinates
 * were fitted to that grid, so plotting a marker is just this projection — no
 * geo library and no per-country polygon data is shipped.
 */

export interface CountryPoint {
  /** Chinese name, matching the values stored in movie-metadata.json. */
  name: string
  lat: number
  lon: number
}

/**
 * Projection fitted to the shipped dot grid by least squares against 15 known
 * city positions (mean residual ~0.6 of one dot):
 *   x = 0.400683 * lon + 75.407993
 *   y = -0.324635 * lat + 30.760796
 */
export const MAP_VIEWBOX = { width: 150, height: 64 }

export function projectToMap(lat: number, lon: number) {
  return {
    x: 0.400683 * lon + 75.407993,
    y: -0.324635 * lat + 30.760796,
  }
}

/**
 * Centroid per country, using the same labels the metadata+stats layer emits.
 * Regions that share a landmass are nudged apart so their markers stay
 * distinguishable at this small scale.
 */
export const COUNTRY_POINTS: CountryPoint[] = [
  { name: '美国', lat: 39.5, lon: -98.4 },
  { name: '中国大陆', lat: 35.0, lon: 104.2 },
  { name: '英国', lat: 53.4, lon: -2.2 },
  { name: '中国香港', lat: 22.3, lon: 114.2 },
  { name: '日本', lat: 36.6, lon: 138.2 },
  { name: '德国', lat: 51.1, lon: 10.4 },
  { name: '法国', lat: 46.6, lon: 2.4 },
  { name: '加拿大', lat: 56.1, lon: -106.3 },
  { name: '印度', lat: 22.0, lon: 79.5 },
  { name: '澳大利亚', lat: -25.3, lon: 133.8 },
  { name: '韩国', lat: 36.5, lon: 127.8 },
  { name: '新西兰', lat: -41.5, lon: 172.8 },
  { name: '意大利', lat: 42.8, lon: 12.6 },
  { name: '西班牙', lat: 40.2, lon: -3.7 },
  { name: '爱尔兰', lat: 53.2, lon: -8.0 },
  { name: '丹麦', lat: 56.0, lon: 9.5 },
  { name: '瑞典', lat: 62.0, lon: 15.0 },
  { name: '挪威', lat: 64.5, lon: 12.0 },
  { name: '芬兰', lat: 63.0, lon: 26.0 },
  { name: '冰岛', lat: 64.9, lon: -18.6 },
  { name: '荷兰', lat: 52.2, lon: 5.3 },
  { name: '比利时', lat: 50.6, lon: 4.6 },
  { name: '奥地利', lat: 47.6, lon: 14.1 },
  { name: '瑞士', lat: 46.8, lon: 8.2 },
  { name: '波兰', lat: 52.1, lon: 19.4 },
  { name: '捷克', lat: 49.8, lon: 15.5 },
  { name: '匈牙利', lat: 47.2, lon: 19.5 },
  { name: '罗马尼亚', lat: 45.9, lon: 25.0 },
  { name: '希腊', lat: 39.1, lon: 21.8 },
  { name: '葡萄牙', lat: 39.6, lon: -8.0 },
  { name: '俄罗斯', lat: 59.0, lon: 60.0 },
  { name: '乌克兰', lat: 48.4, lon: 31.2 },
  { name: '土耳其', lat: 39.0, lon: 35.2 },
  { name: '以色列', lat: 31.4, lon: 35.0 },
  { name: '伊朗', lat: 32.4, lon: 53.7 },
  { name: '阿联酋', lat: 24.0, lon: 54.0 },
  { name: '泰国', lat: 15.1, lon: 101.0 },
  { name: '越南', lat: 16.0, lon: 106.3 },
  { name: '马来西亚', lat: 3.8, lon: 102.0 },
  { name: '新加坡', lat: 1.35, lon: 103.8 },
  { name: '印度尼西亚', lat: -2.5, lon: 118.0 },
  { name: '菲律宾', lat: 12.9, lon: 121.8 },
  { name: '墨西哥', lat: 23.6, lon: -102.6 },
  { name: '巴西', lat: -10.8, lon: -52.9 },
  { name: '阿根廷', lat: -35.4, lon: -65.2 },
  { name: '智利', lat: -35.7, lon: -71.5 },
  { name: '哥伦比亚', lat: 4.6, lon: -74.3 },
  { name: '秘鲁', lat: -9.2, lon: -75.0 },
  { name: '埃及', lat: 26.8, lon: 30.8 },
  { name: '南非', lat: -29.0, lon: 24.7 },
  { name: '中国台湾', lat: 23.7, lon: 121.0 },
  { name: '中国澳门', lat: 22.2, lon: 113.5 },
]

const BY_NAME = new Map(COUNTRY_POINTS.map((point) => [point.name, point]))

export function findCountryPoint(name: string): CountryPoint | undefined {
  return BY_NAME.get(name)
}
