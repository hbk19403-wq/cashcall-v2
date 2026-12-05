import React from "react";
import type { Metadata } from "next";
import { MutualNdaDocument } from "../../../components/MutualNdaDocument";

export const metadata: Metadata = {
  title: "Mutual NDA — Revolve Informatics LLC (d/b/a Cashcall.io)",
  description:
    "Standard Mutual Confidentiality and Non-Disclosure Agreement between Revolve Informatics LLC (d/b/a Cashcall.io) and prospective investors, strategic partners, or evaluators."
};

export default function InvestorMutualNdaPage() {
  return <MutualNdaDocument standalone />;
}
