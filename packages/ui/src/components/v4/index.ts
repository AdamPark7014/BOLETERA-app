// Sistema v4 de Black Ticket: variantes nuevas con alcance propio (`V4Root` + `styles/v4.scss`).
// No alteran ningún componente existente; apps/web puede ignorarlas.
export { V4Icon, ModuleIcon } from './V4Icon';
export type { V4IconProps, ModuleIconProps, ModuleIconId, V4GlyphName } from './V4Icon';
export {
  V4Root,
  V4Logo,
  useV4Theme,
  V4Button,
  v4ButtonClass,
  V4Tag,
  V4Count,
  V4Status,
  V4Live,
  V4Kbd,
  V4Segmented,
  V4Card,
  V4CardHead,
  V4CardBody,
  V4Link,
  V4Meter,
  V4Avatar,
  V4Tabs,
  V4State,
  V4Skeleton,
  V4SrOnly,
  useV4Mounted,
} from './V4';
export type {
  V4Theme,
  V4RootProps,
  V4ButtonProps,
  V4ButtonVariant,
  V4ButtonSize,
  V4Tone,
  V4SegmentedProps,
  V4TabItem,
} from './V4';
export { V4LineChart } from './V4LineChart';
export type { V4LineChartProps, V4LinePoint } from './V4LineChart';
