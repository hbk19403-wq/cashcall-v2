import { useWindowDimensions } from "react-native";
import {
  computeResponsiveLayout,
  type ResponsiveLayoutMetrics
} from "./responsive";

export function useResponsiveLayout(): ResponsiveLayoutMetrics {
  const { width, height } = useWindowDimensions();
  return computeResponsiveLayout(width, height);
}
