import React from "react";
import { render, screen } from "@testing-library/react";

import ReportPage from "@/app/report/page";

describe("Report page", () => {
  it("shows hazard reporting title", () => {
    render(<ReportPage />);
    expect(screen.getByText(/Hazard Reporting/i)).toBeInTheDocument();
  });
});
