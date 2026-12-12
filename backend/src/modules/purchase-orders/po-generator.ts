import {approvalService} from '../orders/approval.service';
import {approvalContentHash} from '../orders/approval-snapshot';
import PDFDocument from 'pdfkit';
// Note: Readable is not needed, PDFDocument handles streaming internally
import { prisma } from '../../lib/prisma';
import { formatDimensions } from '../../utils/format-dimensions';
import { drawOutlinedLine, hasArabic } from '../../services/documents/pdfkit-arabic';

export class POGenerator {
  /**
   * Generate Purchase Order PDF
   */
  async generatePO(poId: string): Promise<Buffer> {
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: poId },
      include: {
        order: {
          include: {
            items: true,
            design: {
              include: {
                files: true,
              },
            },
          },
        },
        vendor: true,
      },
    });

    if (!po) {
      throw new Error('Purchase Order not found');
    }

    const approval=await prisma.approvalRequest.findFirst({where:{orderId:po.orderId},orderBy:{createdAt:'desc'}});
    const designApproved=!!approval&&approval.status==='approved'&&!!po.order.design&&approvalContentHash(po.order.design)===approval.contentHash&&po.printFileUrl===approval.printSnapshotUrl&&po.dielineFileUrl===approval.dielineSnapshotUrl;
    // DEC-PO-03: documented DEC-PO-01 routing approval is the
    // conditional alternative for managed-sourcing orders with no
    // design approval pending. ready_for_routing alone never counts.
    let routingApproved=false;
    if(!designApproved){
      const pendingDesign=await prisma.approvalRequest.findFirst({where:{orderId:po.orderId,status:'pending'}});
      const audit=await prisma.auditLog.findFirst({where:{resource:`order:${po.orderId}`},orderBy:{createdAt:'desc'}});
      const details=(audit?.details??{}) as Record<string,unknown>;
      routingApproved=!!po.order.quoteId&&!pendingDesign&&details.decision==='DEC-PO-01'&&details.to==='ready_for_routing';
    }
    if(!designApproved&&!routingApproved)throw new Error('PO inputs do not match current approved snapshot');
    if(designApproved)await approvalService.verifyBytes(approval!);
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 50,
      });

      const chunks: Buffer[] = [];

      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // A line with Arabic script is outlined (PDFKit cannot shape it); other lines stay PDFKit text.
      const line = (value: string) => {
        if (hasArabic(value)) drawOutlinedLine(doc as any, value, (doc as any)._fontSize);
        else doc.text(value);
      };

      // Header
      doc.fontSize(20).text('PURCHASE ORDER', { align: 'center' });
      doc.moveDown();
      doc.fontSize(14).text(`PO Number: ${po.poNumber}`, { align: 'center' });
      doc.moveDown(2);

      // Vendor Info
      doc.fontSize(12).text('Vendor Information:', { underline: true });
      line(`Company: ${po.vendor.companyName}`);
      line(`Address: ${po.vendor.address}`);
      line(`City: ${po.vendor.city}, ${po.vendor.country}`);
      if (po.vendor.postalCode) {
        line(`Postal Code: ${po.vendor.postalCode}`);
      }
      doc.moveDown();

      // Order Details
      doc.text('Order Details:', { underline: true });
      doc.text(`Customer Order: ${po.order.orderNumber}`);
      if (po.requestedDeliveryDate) {
        doc.text(`Requested Delivery: ${po.requestedDeliveryDate.toLocaleDateString()}`);
      }
      doc.moveDown();

      // Items
      doc.text('Items:', { underline: true });
      doc.moveDown(0.5);

      po.order.items.forEach((item, index) => {
        doc.fontSize(10);
        if (hasArabic(item.productType)) {
          line(`${index + 1}. ${item.productType.toUpperCase()}`);
          doc.text(`Qty: ${item.quantity}`);
        } else {
          doc.text(`${index + 1}. ${item.productType.toUpperCase()}`, { continued: true });
          doc.text(`Qty: ${item.quantity}`, { align: 'right' });
        }
        doc.text(`Dimensions: ${formatDimensions(item.dimensions) ?? 'not specified'}`);
        if (item.material) line(`Material: ${item.material}`);
        if (item.color) line(`Color: ${item.color}`);
        if (item.finish) line(`Finish: ${item.finish}`);
        doc.moveDown(0.5);
      });

      doc.moveDown();

      // Pricing
      doc.text('Pricing:', { underline: true });
      doc.text(`Vendor Cost: ${po.currency} ${Number(po.vendorCost).toFixed(2)}`);
      doc.moveDown();

      // Files
      doc.text('Production Files:', { underline: true });
      if (po.printFileUrl) doc.text(`- Print File: ${po.printFileUrl}`);
      if (po.dielineFileUrl) doc.text(`- Dieline: ${po.dielineFileUrl}`);
      if (po.specsFileUrl) doc.text(`- Specifications: ${po.specsFileUrl}`);
      doc.moveDown();

      // Terms
      doc.fontSize(9).fillColor('gray').text(
        'Terms and Conditions:\n' +
        '1. Quality must meet specifications\n' +
        '2. Delivery must be on time\n' +
        '3. Samples required before full production\n' +
        '4. Payment terms: Net 30 days'
      );

      doc.end();
    });
  }
}

export const poGenerator = new POGenerator();
