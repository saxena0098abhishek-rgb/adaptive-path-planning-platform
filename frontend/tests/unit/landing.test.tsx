import React from "react";
import { render, screen } from "@testing-library/react";

import LandingPage from "@/app/page";

describe("Landing page", () => {
  it("renders project headline", () => {
    render(<LandingPage />);
    expect(screen.getByText(/Adaptive Path Planning and Collision Avoidance/i)).toBeInTheDocument();
  });
});
