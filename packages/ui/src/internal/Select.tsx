/**
 * Native default — Metro picks this; Vite picks `Select.web.tsx`.
 *
 * React Native has no select, and React Strict DOM's `html.select`
 * renders an empty box there, so it's drawn (DrawnSelect).
 */
export { DrawnSelect as Select } from "./DrawnSelect";
export type { SelectHandle, SelectOption, SelectProps } from "../controlSlots";
