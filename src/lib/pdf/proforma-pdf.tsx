import React from 'react';
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { amountInWords, formatAmount, toMinor } from '@/lib/billing/money';
import type { InvoicePdfData } from './invoice-pdf';
import { Letterhead, SIGNATORY } from './letterhead';

const s = StyleSheet.create({
  page: { paddingTop: 166, paddingHorizontal: 24, paddingBottom: 100, fontFamily: 'Times-Roman', fontSize: 11 },
  title: { borderWidth: 1, fontFamily: 'Helvetica-Bold', fontSize: 14, textAlign: 'center', paddingVertical: 2 },
  row: { flexDirection: 'row', borderLeftWidth: 0.7, borderBottomWidth: 0.7 },
  cell: { padding: 2, borderRightWidth: 0.7 },
  bold: { fontFamily: 'Times-Bold' },
  center: { textAlign: 'center' },
  payLine: { flexDirection: 'row', marginBottom: 2 },
});
const widths = ['13%', '51.5%', '12.5%', '23%'];
const date = (value: Date) => value.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });

export function ProformaDocument({ data }: { data: InvoicePdfData }) {
  const bank = data.company.bank;
  const amount = (value: string) => (data.currency === 'USD' ? '$' : data.currency === 'INR' ? '' : data.currency + ' ') + formatAmount(value, data.currency).replace(/\.00$/, '');
  const rows = data.items.map(item => ({
    description: item.description.replace(/₹/g, 'Rs. '), value: amount(item.amount),
    // No tax charged (export, exempt) means 0%, whatever rate is configured.
    rate: (Number(data.cgst) || Number(data.sgst) || Number(data.igst) ? Number(data.gstRate) : 0) + '%',
  }));
  if (Number(data.discount)) rows.push({ description: 'Discount', value: '- ' + amount(data.discount), rate: '' });
  if (Number(data.cgst) || Number(data.sgst) || Number(data.igst)) {
    const gst = toMinor(data.cgst) + toMinor(data.sgst) + toMinor(data.igst);
    rows.push({ description: 'GST @' + Number(data.gstRate) + '%', rate: '', value: (data.currency === 'USD' ? '$' : data.currency === 'INR' ? '' : data.currency + ' ') + formatAmount(gst, data.currency).replace(/\.00$/, '') });
  }
  if (Number(data.roundOff)) rows.push({ description: 'Round off', value: amount(data.roundOff), rate: '' });
  const payDetails = [
    ['A/c Name', bank?.accountName], ['GSTIN', data.company.gstin], ['Bank Name', bank?.name],
    ['A/c No', bank?.accountNumber], ['IFSC Code', bank?.ifsc], ['Swift Code', bank?.swift],
    ['Branch', bank?.branch], ['UPI', bank?.upi], ['Country', 'India'],
  ];
  const totals = [['Total', data.total]];
  if (Number(data.tdsAmount)) totals.push(['Less TDS', '-' + data.tdsAmount], ['Net payable', data.netReceivable]);
  if (Number(data.amountPaid)) totals.push(['Received', data.amountPaid!], ['Balance due', data.balanceDue ?? '0']);

  return <Document title={'Proforma Invoice ' + data.number} author={data.company.legalName}>
    <Page size="A4" style={s.page}>
      <Letterhead company={data.company} />
      <Text style={s.title}>Proforma Invoice</Text>
      <View style={[s.row, { minHeight: 78 }]}>
        <View style={[s.cell, { width: '64.5%', lineHeight: 1.1 }]}>
          <Text>Bill To</Text><Text>{data.client.legalName || data.client.name}</Text>
          {data.client.address && <Text>{data.client.address}</Text>}
          {data.client.gstin && <Text>GST {data.client.gstin}</Text>}
        </View>
        <View style={[s.cell, { width: '35.5%' }]}>
          {[['Invoice', data.number], ['Invoice Dt', date(data.issueDate)], ['PO No', data.poNumber]].map(([label, value]) =>
            value && <View key={label} style={s.payLine}><Text style={{ width: 68 }}>{label}</Text><Text style={{ flex: 1 }}>: {value}</Text></View>)}
        </View>
      </View>
      <View style={s.row} minPresenceAhead={22}>
        {['Sr No', 'Particulars', 'Tax rate', 'Amount'].map((h, i) =>
          <Text key={h} style={[s.cell, s.bold, s.center, { width: widths[i] }]}>{h}</Text>)}
      </View>
      {rows.map((r, i) => <View key={i} style={[s.row, { minHeight: Math.max(20, 110 / rows.length) }]}>
        {[String(i + 1), r.description, r.rate, r.value].map((v, j) =>
          <Text key={j} style={[s.cell, { width: widths[j], textAlign: j === 1 ? 'left' : 'center' }]}>{v}</Text>)}
      </View>)}
      {totals.map(([label, value], i) => <View key={label} wrap={false} style={s.row}>
        <Text style={[s.cell, { width: '64.5%', fontFamily: 'Helvetica-Bold', fontSize: 9 }]}>{i === 0 ? amountInWords(toMinor(value), data.currency) : ''}</Text>
        <Text style={[s.cell, s.bold, { width: widths[2] }]}>{label}</Text>
        <Text style={[s.cell, s.bold, s.center, { width: widths[3] }]}>{amount(value)}</Text>
      </View>)}
      {data.taxTreatment === 'EXPORT_LUT' && <View style={s.row}>
        <Text style={[s.cell, { width: '100%' }]}>Supply meant for export of services under Letter of Undertaking without payment of integrated tax.</Text>
      </View>}
      <View wrap={false}>
        <View style={s.row}><Text style={[s.cell, s.bold, { width: '100%' }]}>PAYMENT DETAILS</Text></View>
        <View style={[s.row, { minHeight: 120 }]}>
          <View style={[s.cell, { width: '64.5%' }]}>
            {payDetails.map(([label, value]) => value && <View key={label} style={s.payLine}>
              <Text style={{ width: 72 }}>{label}</Text><Text style={{ flex: 1 }}>: {value}</Text>
            </View>)}
          </View>
          <View style={[s.cell, { width: '35.5%', alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ fontSize: 10, marginTop: 18, marginBottom: 8 }}>{SIGNATORY}</Text>
            <Text style={s.bold}>Authorised Signatory</Text>
          </View>
        </View>
      </View>
    </Page>
  </Document>;
}
