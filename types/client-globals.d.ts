/** Minimal ambient types for the concatenated browser bundle (client.js). */
interface Window {
  __ModuleLoader__: { load: (mod: { id: string; factory: (require: (id: string) => any) => any }) => void };
}

declare module 'react' {
  interface ReactElement {
    type: any;
    props: any;
    key: any;
  }
  type ReactNode = ReactElement | string | number | boolean | null | undefined | ReactNode[];
  interface CSSProperties {
    [key: string]: string | number | undefined;
  }
  interface RefObject<T> {
    current: T;
  }
  interface SyntheticEvent {
    key: string;
    target: any;
    currentTarget: any;
    preventDefault: () => void;
    stopPropagation: () => void;
    shiftKey?: boolean;
  }
  export function createElement(type: any, props?: Record<string, any> | null, ...children: any[]): ReactElement;
  export const Fragment: any;
  export function useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  export function useEffect(effect: () => void | (() => void), deps?: any[]): void;
  export function useRef<T>(initial: T): RefObject<T>;
  export function useCallback<T extends (...args: any[]) => any>(fn: T, deps: any[]): T;
  const React: any;
  export default React;
}
