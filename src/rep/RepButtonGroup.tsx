import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";

type RepButtonGroupProps = {
  "aria-label": string;
  className?: string;
  children: ReactNode;
};

/** Keyboard navigable toolbar for related representative actions. */
export function RepButtonGroup({ "aria-label": ariaLabel, className = "", children }: RepButtonGroupProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const getItems = () =>
    Array.from(groupRef.current?.querySelectorAll<HTMLElement>("[data-rep-action-item]") ?? []);

  useLayoutEffect(() => {
    Array.from(groupRef.current?.querySelectorAll<HTMLElement>("[data-rep-action-item]") ?? []).forEach((item, index) => {
      item.tabIndex = index === 0 ? 0 : -1;
    });
  }, []);

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    const focused = event.target;
    if (!(focused instanceof HTMLElement) || !focused.hasAttribute("data-rep-action-item")) return;
    getItems().forEach((item) => {
      item.tabIndex = item === focused ? 0 : -1;
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = getItems();
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (currentIndex < 0 || items.length < 2) return;

    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % items.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + items.length) % items.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex === undefined) return;

    event.preventDefault();
    items[nextIndex]?.focus();
  };

  return (
    <div
      ref={groupRef}
      className={className}
      role="toolbar"
      aria-label={ariaLabel}
      onFocusCapture={handleFocus}
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
}
