import {
  formatDateDDMMYYYY,
  TournamentEntryRecord,
  TournamentRecord,
  TournamentTier,
} from '@archers-legion/shared';

export async function generateTournamentReportPdf(params: {
  tournament: TournamentRecord;
  tiers: TournamentTier[];
  entries: TournamentEntryRecord[];
  playerNames: Map<string, string>;
}): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const { tournament, tiers, entries, playerNames } = params;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  let y = 16;

  // Header
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 0, pageW, 297, 'F');

  doc.setTextColor(23, 37, 84);
  doc.setFontSize(18);
  doc.text(tournament.name, 14, y);
  y += 7;

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(10);
  doc.text(
    `Date: ${formatDateDDMMYYYY(tournament.date)}  |  Rounds/Player: ${tournament.totalRoundsPerDay}`,
    14,
    y
  );
  y += 8;

  // Sort standings by passedCount desc, failedCount asc
  const standings = [...entries].sort((a, b) => {
    const pa = a.passedCount ?? 0;
    const pb = b.passedCount ?? 0;
    if (pb !== pa) return pb - pa;
    return (a.failedCount ?? 0) - (b.failedCount ?? 0);
  });

  // Winner highlight
  if (standings.length > 0) {
    const top = standings[0];
    const topName = playerNames.get(top.id) ?? top.id;
    doc.setFillColor(220, 252, 231);
    doc.setDrawColor(34, 197, 94);
    doc.roundedRect(14, y, pageW - 28, 14, 3, 3, 'FD');
    doc.setTextColor(22, 101, 52);
    doc.setFontSize(11);
    doc.text(
      `Top Performer: ${topName} (${top.passedCount ?? 0}/${tiers.length} challenges passed)`,
      18,
      y + 9
    );
    y += 20;
  }

  // Pass / Fail distribution bar
  const totalPassed = entries.reduce((s, e) => s + (e.passedCount ?? 0), 0);
  const totalFailed = entries.reduce((s, e) => s + (e.failedCount ?? 0), 0);
  const totalAtt = totalPassed + totalFailed;
  doc.setTextColor(23, 37, 84);
  doc.setFontSize(11);
  doc.text(`Pass / Fail Distribution (${totalPassed} Pass / ${totalFailed} Fail)`, 14, y);
  y += 4;
  const barW = pageW - 28;
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(14, y, barW, 5, 2, 2, 'F');
  if (totalAtt > 0) {
    const passW = (totalPassed / totalAtt) * barW;
    doc.setFillColor(34, 197, 94);
    doc.roundedRect(14, y, passW, 5, 2, 2, 'F');
    if (barW - passW > 0) {
      doc.setFillColor(239, 68, 68);
      doc.rect(14 + passW, y, barW - passW, 5, 'F');
    }
  }
  y += 12;

  doc.setTextColor(23, 37, 84);
  doc.setFontSize(11);
  doc.text('Challenge Points', 14, y);
  y += 6;
  doc.setTextColor(100, 116, 139);
  doc.setFontSize(9);
  for (let i = 0; i < tiers.length; i++) {
    const points = Number(tiers[i].points ?? 0);
    const pointLabel = points === 0 || Object.is(points, -0) ? '0' : String(Number(points.toFixed(2)));
    const lines = doc.splitTextToSize(`C${i + 1}. ${tiers[i].name}: ${pointLabel} points`, barW);
    for (const line of lines) {
      if (y > 275) {
        doc.addPage();
        y = 16;
      }
      doc.text(line, 14, y);
      y += 4.5;
    }
  }
  y += 4;

  // Per-player progress
  doc.setTextColor(23, 37, 84);
  doc.setFontSize(12);
  doc.text('Final Standings & Progress', 14, y);
  y += 6;

  for (let i = 0; i < standings.length; i++) {
    if (y > 270) {
      doc.addPage();
      y = 16;
    }
    const e = standings[i];
    const pName = playerNames.get(e.id) ?? e.id;
    const passed = e.passedCount ?? 0;
    const failed = e.failedCount ?? 0;
    const rounds = e.roundsUsedToday ?? 0;
    const pct = tiers.length > 0 ? Math.min(1, passed / tiers.length) : 0;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, y, barW, 18, 2, 2, 'FD');

    doc.setTextColor(23, 37, 84);
    doc.setFontSize(10);
    doc.text(`#${i + 1}  ${pName}`, 18, y + 6);

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(9);
    doc.text(
      `Passed: ${passed}/${tiers.length}  |  Failed: ${failed}  |  Rounds: ${rounds}/${tournament.totalRoundsPerDay}`,
      18,
      y + 12
    );

    // Progress bar on right
    const progW = 44;
    const progX = pageW - 18 - progW;
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(progX, y + 7, progW, 4, 1.5, 1.5, 'F');
    if (pct > 0) {
      doc.setFillColor(37, 99, 235);
      doc.roundedRect(progX, y + 7, progW * pct, 4, 1.5, 1.5, 'F');
    }

    y += 21;
  }

  const fileName = `${tournament.name.replace(/[^a-z0-9_-]/gi, '_')}_report.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({ title: `${tournament.name} Report`, files: [file] });
      return;
    } catch {
      // Fallback to download
    }
  }
  doc.save(fileName);
}
