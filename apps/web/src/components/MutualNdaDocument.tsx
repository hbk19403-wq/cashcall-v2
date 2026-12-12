"use client";

import React from "react";
import Link from "next/link";

interface MutualNdaDocumentProps {
  /** When true, hides the "Open Full-Page View" link (used inside /investors/nda). */
  readonly standalone?: boolean;
}

const blankSpan: React.CSSProperties = {
  display: "inline-block",
  borderBottom: "1px solid #0f172a",
  minWidth: 150,
  height: 14,
  verticalAlign: "baseline",
  margin: "0 2px"
};

const noticeFieldRow: React.CSSProperties = {
  display: "flex",
  alignItems: "flex-end",
  gap: 6,
  marginBottom: 8,
  fontSize: 13
};

const noticeFieldLine: React.CSSProperties = {
  flex: 1,
  borderBottom: "1px solid #64748b",
  minHeight: 16
};

/**
 * Full-text Mutual Confidentiality and Non-Disclosure Agreement
 * Revolve Informatics LLC (d/b/a Cashcall.io) & Counterparty (left blank for execution).
 */
export function MutualNdaDocument({ standalone = false }: MutualNdaDocumentProps) {
  return (
    <section id="mutual-nda" className="cc-card" style={{ marginBottom: 0, borderColor: "#334155" }}>
      {/* Action Toolbar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 14
        }}
      >
        <div>
          <span className="cc-badge cc-badge-ok">STANDARD MUTUAL NDA · READY FOR COUNTERPARTY EXECUTION</span>
          <h2 style={{ margin: "6px 0 2px 0", fontSize: 20, color: "#f8fafc" }}>
            Mutual Confidentiality and Non-Disclosure Agreement
          </h2>
          <p style={{ margin: 0, fontSize: 12.5, color: "#94a3b8" }}>
            Revolve Informatics LLC (d/b/a Cashcall.io) &amp; Counterparty — other signing side intentionally left blank.
            Return countersigned copy to{" "}
            <a href="mailto:founder@cashcall.io" style={{ color: "#34d399", fontWeight: 700 }}>
              founder@cashcall.io
            </a>
            .
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a
            href="/CashCall_Mutual_NDA.pdf"
            download="CashCall_Mutual_NDA_Revolve_Informatics.pdf"
            className="cc-btn-primary"
            style={{ textDecoration: "none", fontSize: 12.5 }}
          >
            Download Blank 4-Page PDF ↓
          </a>
          <button
            type="button"
            className="cc-btn-print"
            style={{ fontSize: 12.5 }}
            onClick={() => window.print()}
          >
            Print / Save PDF
          </button>
          {standalone ? (
            <Link
              href="/investors"
              className="cc-btn-print"
              style={{ textDecoration: "none", fontSize: 12.5 }}
            >
              ← Back to Investors
            </Link>
          ) : (
            <Link
              href="/investors/nda"
              className="cc-btn-print"
              style={{ textDecoration: "none", fontSize: 12.5 }}
            >
              Standalone Page ↗
            </Link>
          )}
        </div>
      </div>

      {/* Crisp Executive White Legal Paper Container */}
      <article
        aria-label="Mutual Confidentiality and Non-Disclosure Agreement"
        style={{
          background: "#ffffff",
          color: "#111827",
          border: "1px solid #cbd5e1",
          borderTop: "4px solid #0f172a",
          borderRadius: 8,
          padding: "32px clamp(20px, 4vw, 48px)",
          fontFamily: 'Georgia, "Times New Roman", Times, serif',
          fontSize: 14,
          lineHeight: 1.65,
          boxShadow: "0 10px 28px rgba(2, 6, 23, 0.25)"
        }}
      >
        <header
          style={{
            textAlign: "center",
            borderBottom: "2px solid #0f172a",
            paddingBottom: 14,
            marginBottom: 22
          }}
        >
          <h3
            style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: "clamp(18px, 2.3vw, 23px)",
              fontWeight: 800,
              letterSpacing: "0.015em",
              color: "#0f172a",
              margin: "0 0 6px 0",
              lineHeight: 1.25
            }}
          >
            MUTUAL CONFIDENTIALITY AND NON-DISCLOSURE AGREEMENT
          </h3>
          <p
            style={{
              fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
              fontSize: 12.5,
              fontWeight: 600,
              color: "#475569",
              margin: 0
            }}
          >
            Protecting Proprietary Software, SaaS Architecture, Fintech &amp; Commercial Intellectual Property
          </p>
        </header>

        <p style={{ margin: "0 0 14px 0", textAlign: "justify" }}>
          <strong>THIS MUTUAL CONFIDENTIALITY AND NON-DISCLOSURE AGREEMENT</strong> (this &ldquo;
          <strong>Agreement</strong>&rdquo;) is entered into and made effective as of{" "}
          <span style={{ ...blankSpan, minWidth: 115 }} aria-label="Effective Date blank" />, 20
          <span style={{ ...blankSpan, minWidth: 28 }} aria-label="Year blank" /> (the &ldquo;
          <strong>Effective Date</strong>&rdquo;), by and between <strong>REVOLVE INFORMATICS LLC</strong>, a limited
          liability company doing business as <strong>Cashcall.io</strong>, together with its affiliates, subsidiaries,
          successors, and assigns (hereinafter, &ldquo;<strong>Cashcall.io</strong>&rdquo;), and{" "}
          <span style={{ ...blankSpan, minWidth: 200 }} aria-label="Counterparty legal name blank" />, a{" "}
          <span style={{ ...blankSpan, minWidth: 130 }} aria-label="Entity type and jurisdiction blank" /> (entity type
          and jurisdiction), together with its affiliates, subsidiaries, successors, and assigns (hereinafter, &ldquo;
          <strong>Counterparty</strong>&rdquo;). Cashcall.io and Counterparty are each referred to herein individually
          as a &ldquo;<strong>Party</strong>&rdquo; and collectively as the &ldquo;<strong>Parties.</strong>&rdquo;
        </p>

        <p
          style={{
            fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
            fontSize: 13,
            fontWeight: 800,
            letterSpacing: "0.04em",
            margin: "18px 0 12px 0",
            color: "#0f172a"
          }}
        >
          WITNESSETH:
        </p>

        <p style={{ margin: "0 0 14px 0", textAlign: "justify" }}>
          <strong>WHEREAS</strong>, Cashcall.io has conceived, developed, and owns valuable proprietary technology,
          software platforms, and intellectual property relating to its enterprise restaurant financial visibility,
          invoice OCR, POS/payroll integration, per-organization KMS envelope encryption, and embedded fintech SaaS platform (including{" "}
          <em>cashcall.io</em> and <em>portal.hbk-usa.net</em>), including without limitation: (i) all source code,
          object code, software repositories, algorithms, machine-learning and multi-modal vision OCR models, AI Virtual
          CFO engines, database schemas, PostgreSQL/pgvector architectures, APIs, endpoints, user interfaces (UI/UX),
          system architecture, sandbox environments, prototypes, formulas, designs, diagrams, test results, inventions,
          research projects, and product roadmaps; (ii) business, operational, and fintech models, pricing tiers, unit
          economics, B2B bill-pay workflows, GPO/vendor rebate structures, underwriting methodologies, financial
          projections, customer and operator lists, supplier lists, and marketing strategies; (iii) personnel and
          contractor compensation, skills, and organizational data; (iv) data submitted by Cashcall.io&rsquo;s
          customers, restaurant operators, consultants, or partners; and (v) any other non-public information which, if
          disclosed or misused, could adversely affect Cashcall.io (collectively, &ldquo;
          <strong>Cashcall.io Confidential Information</strong>&rdquo;); and
        </p>

        <p style={{ margin: "0 0 14px 0", textAlign: "justify" }}>
          <strong>WHEREAS</strong>, Counterparty has developed certain confidential and proprietary information relating
          to its business, including without limitation: (i) technical information concerning Counterparty&rsquo;s
          products and services, including product know-how, formulas, designs, devices, diagrams, software code, test
          results, processes, inventions, research projects and product development, technical memoranda, and
          correspondence; (ii) information concerning Counterparty&rsquo;s business, including cost information,
          profits, sales, accounting and unpublished financial information, business plans, marketing methods, customer
          and supplier lists, and advertising strategies; (iii) information concerning Counterparty&rsquo;s employees;
          (iv) information submitted by Counterparty&rsquo;s customers, suppliers, consultants, or partners; and (v) any
          other non-public information which, if disclosed or misused, could adversely affect Counterparty
          (collectively, &ldquo;<strong>Counterparty Confidential Information</strong>&rdquo;, and together with
          Cashcall.io Confidential Information, the &ldquo;<strong>Confidential Information</strong>&rdquo;); and
        </p>

        <p style={{ margin: "0 0 14px 0", textAlign: "justify" }}>
          <strong>WHEREAS</strong>, the Parties desire to disclose certain Confidential Information to one another
          solely for the limited purpose of evaluating a potential strategic, investment, technical assessment, or
          commercial partnership between the Parties (the &ldquo;<strong>Permitted Purpose</strong>&rdquo;), subject
          strictly to the terms and protections of this Agreement.
        </p>

        <p style={{ margin: "0 0 14px 0", textAlign: "justify" }}>
          <strong>NOW, THEREFORE</strong>, in consideration of the mutual covenants and promises set forth herein, and
          for other good and valuable consideration, the receipt and sufficiency of which are hereby acknowledged, the
          Parties agree as follows:
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>1. Incorporation of Recitals.</strong> The foregoing recitals are true, accurate, and incorporated
          into this Agreement as substantive provisions hereof.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>2. Strict Purpose Limitation; Non-Use; Safeguarding.</strong> Each Party (as &ldquo;
          <strong>Receiving Party</strong>&rdquo;) acknowledges that the other Party&rsquo;s (&ldquo;
          <strong>Disclosing Party</strong>&rdquo;) Confidential Information constitutes valuable, special, and unique
          proprietary assets and trade secrets. Receiving Party shall: (a) hold all Confidential Information in strict
          confidence using at least the same degree of care it uses to protect its own most sensitive source code and
          trade secrets, and never less than reasonable care; (b){" "}
          <strong>
            use Confidential Information solely and exclusively for the Permitted Purpose, and for no other internal,
            commercial, competitive, or product-development purpose whatsoever
          </strong>
          ; and (c) not copy, duplicate, reproduce, publish, distribute, or disclose Confidential Information to any
          third party without Disclosing Party&rsquo;s prior written consent in each instance. Receiving Party may
          disclose Confidential Information solely to its officers, directors, employees, and technical advisors
          (&ldquo;<strong>Representatives</strong>&rdquo;) who have a strict need to know for the Permitted Purpose and
          who are bound by written confidentiality and non-use obligations at least as protective as this Agreement.
          Receiving Party shall remain strictly and directly liable for any breach of this Agreement by its
          Representatives.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>3. Ownership of Intellectual Property; No License; Prohibition on Reverse Engineering.</strong> All
          Confidential Information, and all patents, copyrights, trade secrets, trademarks, database rights, and other
          intellectual property rights therein (including all Cashcall.io software code, schemas, OCR pipelines,
          encryption architecture, and fintech workflows), shall remain the sole and exclusive property of Disclosing
          Party. Nothing in this Agreement grants Receiving Party any right, title, interest, or implied license in or
          to Disclosing Party&rsquo;s Confidential Information or intellectual property.{" "}
          <strong>
            Receiving Party shall not, and shall not permit any Representative or third party to, reverse engineer,
            decompile, disassemble, scrape, benchmark, derive source code or underlying algorithms from, or create
            derivative works based upon any software, sandbox environment, API, prototype, or Confidential Information
            provided by Disclosing Party.
          </strong>
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>4. Feedback.</strong> If Receiving Party or its Representatives provide any suggestions, comments,
          architectural critiques, enhancement requests, or feedback regarding Disclosing Party&rsquo;s products,
          platform, or Confidential Information (&ldquo;<strong>Feedback</strong>&rdquo;), Disclosing Party shall
          exclusively own all right, title, and interest in and to such Feedback and may freely use, commercialize, and
          incorporate it without restriction or compensation.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>5. Exclusions.</strong> The obligations of Section 2 shall not apply to specific information that
          Receiving Party proves by clear and convincing contemporaneous written records: (a) was lawfully in Receiving
          Party&rsquo;s possession without restriction prior to disclosure by Disclosing Party; (b) is or becomes
          generally known to the public through no wrongful act or breach by Receiving Party or its Representatives; (c)
          is rightfully received by Receiving Party from an independent third party without breach of any obligation of
          confidentiality; or (d) is independently developed by Receiving Party&rsquo;s personnel who had no access to
          or knowledge of Disclosing Party&rsquo;s Confidential Information. Any combination of features or architectural
          components shall not be deemed within the foregoing exclusions merely because individual elements are in the
          public domain.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>6. Compelled Disclosure.</strong> If Receiving Party is required by applicable law, court order, or
          valid subpoena to disclose Disclosing Party&rsquo;s Confidential Information, Receiving Party shall provide
          Disclosing Party prompt prior written notice (unless legally prohibited) to enable Disclosing Party to seek a
          protective order, shall cooperate reasonably with Disclosing Party&rsquo;s efforts to limit disclosure, and
          shall disclose only the minimum portion legally required.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>7. Return and Permanent Destruction.</strong> Within five (5) business days following Disclosing
          Party&rsquo;s written request or termination of discussions regarding the Permitted Purpose, Receiving Party
          shall promptly return or permanently destroy and erase (including purging from all servers, cloud
          environments, local drives, and backups to the extent technically feasible) all Confidential Information and
          all copies, extracts, notes, and analyses derived therefrom, and shall deliver a written certification signed
          by an executive officer confirming full compliance with this Section 7.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>8. Remedies; Injunctive Relief; Attorneys&rsquo; Fees.</strong> Receiving Party acknowledges that any
          unauthorized disclosure, use, or reverse engineering of Confidential Information will cause immediate and
          irreparable harm to Disclosing Party for which monetary damages would be inadequate. Accordingly, Disclosing
          Party shall be entitled to seek immediate temporary, preliminary, and permanent injunctive relief and specific
          performance without the necessity of posting bond or proving actual damages, in addition to all other remedies
          available at law or in equity (including under the Texas Uniform Trade Secrets Act and the federal Defend
          Trade Secrets Act). In any action or proceeding arising out of this Agreement, the prevailing Party shall be
          entitled to recover all reasonable attorneys&rsquo; fees, expert fees, and court costs from the non-prevailing
          Party.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>9. Term and Survival.</strong> This Agreement shall govern all disclosures made from the Effective
          Date until terminated by either Party upon written notice. Notwithstanding termination, Receiving Party&rsquo;s
          obligations of confidentiality, non-use, and non-reverse engineering shall survive for five (5) years
          following termination, provided that with respect to all trade secrets, source code, software architecture,
          and customer data, such obligations shall survive perpetually for so long as such information remains
          protected under applicable law.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>10. No Obligation; No Warranty.</strong> Nothing herein obligates either Party to enter into any
          further agreement or transaction. All Confidential Information is provided &ldquo;AS IS&rdquo; without
          warranty of any kind.
        </p>

        <p style={{ margin: "0 0 13px 0", textAlign: "justify" }}>
          <strong>11. Assignment; Severability; Waiver.</strong> Neither Party may assign this Agreement without the
          other Party&rsquo;s prior written consent, except that Cashcall.io may assign this Agreement without consent
          to an affiliate or in connection with a merger, reorganization, or sale of all or substantially all of its
          assets. If any provision is held invalid or unenforceable, it shall be modified to the minimum extent
          necessary to make it enforceable while preserving the Parties&rsquo; intent, and the remainder shall remain in
          full force. No waiver shall be effective unless in writing and signed by the waiving Party.
        </p>

        <p style={{ margin: "0 0 10px 0", textAlign: "justify" }}>
          <strong>12. Notices.</strong> All notices hereunder shall be in writing and deemed given when delivered (a)
          personally, (b) by guaranteed overnight courier, (c) by certified mail, return receipt requested, or (d) by
          electronic mail with confirmed transmission receipt, addressed as follows:
        </p>

        <div style={{ overflowX: "auto", margin: "12px 0 18px 0" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 13.5,
              lineHeight: 1.55,
              minWidth: 480
            }}
          >
            <thead>
              <tr>
                <th
                  style={{
                    background: "#0f172a",
                    color: "#ffffff",
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: 12.5,
                    fontWeight: 700,
                    textAlign: "left",
                    padding: "9px 14px",
                    border: "1px solid #0f172a",
                    width: "50%"
                  }}
                >
                  If to Cashcall.io
                </th>
                <th
                  style={{
                    background: "#0f172a",
                    color: "#ffffff",
                    fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
                    fontSize: 12.5,
                    fontWeight: 700,
                    textAlign: "left",
                    padding: "9px 14px",
                    border: "1px solid #0f172a",
                    width: "50%"
                  }}
                >
                  If to Counterparty
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ padding: "12px 14px", border: "1px solid #cbd5e1", verticalAlign: "top", color: "#0f172a" }}>
                  <strong>Revolve Informatics LLC (d/b/a Cashcall.io)</strong>
                  <br />
                  Attn: Syam Namballa, Founder &amp; CEO
                  <br />
                  Email: founder@cashcall.io
                  <br />
                  Web: https://cashcall.io
                </td>
                <td style={{ padding: "12px 14px", border: "1px solid #cbd5e1", verticalAlign: "top", color: "#475569" }}>
                  <div style={noticeFieldRow}>
                    <span style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: 11.5, fontWeight: 600 }}>Entity:</span>
                    <span style={noticeFieldLine} />
                  </div>
                  <div style={noticeFieldRow}>
                    <span style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: 11.5, fontWeight: 600 }}>Attn:</span>
                    <span style={noticeFieldLine} />
                  </div>
                  <div style={noticeFieldRow}>
                    <span style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: 11.5, fontWeight: 600 }}>Address:</span>
                    <span style={noticeFieldLine} />
                  </div>
                  <div style={noticeFieldRow}>
                    <span style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: 11.5, fontWeight: 600 }}>City / St / ZIP:</span>
                    <span style={noticeFieldLine} />
                  </div>
                  <div style={{ ...noticeFieldRow, marginBottom: 0 }}>
                    <span style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif', fontSize: 11.5, fontWeight: 600 }}>Email:</span>
                    <span style={noticeFieldLine} />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p style={{ margin: "0 0 14px 0", textAlign: "justify" }}>
          <strong>13. Governing Law; Waiver of Jury Trial; Entire Agreement.</strong> This Agreement shall be governed
          by and construed in accordance with the laws of the State of Texas, without regard to conflict-of-law
          principles.{" "}
          <strong>
            EACH PARTY IRREVOCABLY WAIVES ANY RIGHT TO A JURY TRIAL IN ANY ACTION ARISING OUT OF OR RELATING TO THIS
            AGREEMENT.
          </strong>{" "}
          This Agreement constitutes the entire agreement between the Parties regarding its subject matter, supersedes
          all prior discussions or templates, and may be amended only in writing signed by both Parties. This Agreement
          may be executed electronically and in counterparts, each of which shall be deemed an original.
        </p>

        <p style={{ margin: "18px 0 16px 0", textAlign: "justify" }}>
          <strong>IN WITNESS WHEREOF</strong>, intending to be legally bound hereby, the Parties have caused this Mutual
          Confidentiality and Non-Disclosure Agreement to be executed by their duly authorized representatives as of the
          Effective Date.
        </p>

        {/* Side-by-Side Signature Blocks (Counterparty side blank) */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 20,
            marginTop: 14,
            fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif'
          }}
        >
          <div
            style={{
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              borderRadius: 4,
              padding: "18px 20px"
            }}
          >
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 800,
                color: "#0f172a",
                textTransform: "uppercase",
                minHeight: 38,
                lineHeight: 1.35,
                marginBottom: 24
              }}
            >
              REVOLVE INFORMATICS LLC
              <br />
              (D/B/A CASHCALL.IO)
            </div>
            <div style={{ borderBottom: "1.2px solid #0f172a", height: 26, marginBottom: 4 }} />
            <div style={{ fontSize: 11.5, color: "#475569", marginBottom: 14 }}>Signature</div>
            <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 10 }}>
              <strong>By:</strong> Syam Namballa
            </div>
            <div style={{ fontSize: 13, color: "#0f172a", marginBottom: 18 }}>
              <strong>Title:</strong> Founder &amp; CEO
            </div>
            <div style={{ borderBottom: "1.2px solid #0f172a", height: 20, marginBottom: 4 }} />
            <div style={{ fontSize: 11.5, color: "#475569" }}>Date</div>
          </div>

          <div
            style={{
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              borderRadius: 4,
              padding: "18px 20px"
            }}
          >
            <div style={{ minHeight: 38, marginBottom: 24 }}>
              <div style={{ borderBottom: "1.2px solid #475569", height: 20, marginBottom: 4 }} />
              <div style={{ fontSize: 11, fontWeight: 600, color: "#64748b" }}>
                Counterparty Legal Entity Name
              </div>
            </div>
            <div style={{ borderBottom: "1.2px solid #0f172a", height: 26, marginBottom: 4 }} />
            <div style={{ fontSize: 11.5, color: "#475569", marginBottom: 14 }}>Signature</div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, fontSize: 13, color: "#0f172a", marginBottom: 10 }}>
              <strong>By:</strong>
              <span style={{ flex: 1, borderBottom: "1px solid #475569", minHeight: 16 }} />
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6, fontSize: 13, color: "#0f172a", marginBottom: 18 }}>
              <strong>Title:</strong>
              <span style={{ flex: 1, borderBottom: "1px solid #475569", minHeight: 16 }} />
            </div>
            <div style={{ borderBottom: "1.2px solid #0f172a", height: 20, marginBottom: 4 }} />
            <div style={{ fontSize: 11.5, color: "#475569" }}>Date</div>
          </div>
        </div>

        <footer
          style={{
            marginTop: 26,
            paddingTop: 10,
            borderTop: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
            fontSize: 11,
            color: "#64748b"
          }}
        >
          <span>Mutual NDA — Revolve Informatics LLC (d/b/a Cashcall.io) &amp; Counterparty</span>
          <span>Blank Standard Execution Form</span>
        </footer>
      </article>
    </section>
  );
}
