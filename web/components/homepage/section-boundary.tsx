"use client";

import { Component, type ReactNode } from "react";

/** A section that fails to render disappears; the rest of the page stays. */
export class SectionBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
