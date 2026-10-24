/**
 * Safaricom Daraja API Endpoints Registry — SERVER ONLY.
 *
 * Contains the official Safaricom Daraja Production & Sandbox URLs
 * provisioned at Go-Live across all Daraja API products, with primary
 * helpers for M-PESA EXPRESS (Lipa Na M-Pesa Online / STK Push).
 */

export type DarajaEnvironment = 'sandbox' | 'production';

export const DARAJA_BASE_URLS: Record<DarajaEnvironment, string> = {
  production: 'https://api.safaricom.co.ke',
  sandbox: 'https://sandbox.safaricom.co.ke',
} as const;

/**
 * Relative API paths shared across Daraja environments.
 */
export const DARAJA_PATHS = {
  // Authentication (Proxy:OAuth2Token)
  oauthGenerate: '/oauth/v1/generate',
  oauthClientCredentials: '/oauth/v1/generate?grant_type=client_credentials',

  // M-PESA EXPRESS — Lipa na M-Pesa Production (Active Integration Scope)
  stkPush: '/mpesa/stkpush/v1/processrequest',
  stkPushQuery: '/mpesa/stkpushquery/v1/query',

  // TransactionStatus (Proxy:TransactionStatus)
  transactionStatus: '/mpesa/transactionstatus/v1/query',

  // AccountBalance (Proxy:AccountBalance)
  accountBalance: '/mpesa/accountbalance/v1/query',

  // Reversal (Proxy:Reversal)
  reversal: '/mpesa/reversal/v1/request',

  // C2B v2 & C2B PayBill v1 (Proxy:C2B_v2, Proxy:C2B_v1)
  c2bRegisterUrlV2: '/mpesa/c2b/v2/registerurl',
  c2bRegisterUrlV1: '/mpesa/c2b/v1/registerurl',

  // B2C (Proxy:B2C)
  b2cPaymentRequest: '/mpesa/b2c/v1/paymentrequest',

  // B2B — BusinessBuyGoods, BusinessPayBill, B2CAccountTopUp
  b2bPaymentRequest: '/mpesa/b2b/v1/paymentrequest',

  // Dynamic QRCode (Proxy:Dynamic QRCode)
  dynamicQrCode: '/mpesa/qrcode/v1/generate',

  // Bill Manager Generic API
  billManagerOptIn: '/v1/billmanager-invoice/v1/billmanager-invoice/optin',
  billManagerSingleInvoicing: '/v1/billmanager-invoice/v1/billmanager-invoice/single-invoicing',
  billManagerBulkInvoicing: '/v1/billmanager-invoice/v1/billmanager-invoice/bulk-invoicing',
  billManagerReconciliation: '/v1/billmanager-invoice/v1/billmanager-invoice/reconciliation',
  billManagerCancelSingleInvoice: '/v1/billmanager-invoice/v1/billmanager-invoice/cancel-single-invoice',
  billManagerCancelBulkInvoice: '/v1/billmanager-invoice/v1/billmanager-invoice/cancel-bulk-invoice',
  billManagerUpdateOptInDetails: '/v1/billmanager-invoice/v1/billmanager-invoice/change-optin-details',
  billManagerUpdateSingleInvoice: '/v1/billmanager-invoice/v1/billmanager-invoice/change-invoice',
  billManagerUpdateBulkInvoices: '/v1/billmanager-invoice/v1/billmanager-invoice/change-invoices',
} as const;

/**
 * Exact Safaricom Daraja Production URLs provisioned at Go-Live.
 */
export const DARAJA_PRODUCTION_URLS = {
  baseUrl: DARAJA_BASE_URLS.production,

  // Proxy:OAuth2Token
  oauthGenerate: 'https://api.safaricom.co.ke/oauth/v1/generate',
  oauthClientCredentials: 'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',

  // M-PESA EXPRESS (Lipa na Mpesa Production)
  stkPush: 'https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest',
  stkPushQuery: 'https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query',

  // Reversal
  reversal: 'https://api.safaricom.co.ke/mpesa/reversal/v1/request',

  // C2B v2 & C2B PayBill v1
  c2bRegisterUrlV2: 'https://api.safaricom.co.ke/mpesa/c2b/v2/registerurl',
  c2bRegisterUrlV1: 'https://api.safaricom.co.ke/mpesa/c2b/v1/registerurl',

  // TransactionStatus
  transactionStatus: 'https://api.safaricom.co.ke/mpesa/transactionstatus/v1/query',

  // AccountBalance
  accountBalance: 'https://api.safaricom.co.ke/mpesa/accountbalance/v1/query',

  // B2C
  b2cPaymentRequest: 'https://api.safaricom.co.ke/mpesa/b2c/v1/paymentrequest',

  // B2B (BusinessBuyGoods, BusinessPayBill, B2CAccountTopUp)
  b2bBusinessBuyGoods: 'https://api.safaricom.co.ke/mpesa/b2b/v1/paymentrequest',
  b2bBusinessPayBill: 'https://api.safaricom.co.ke/mpesa/b2b/v1/paymentrequest',
  b2bAccountTopUp: 'https://api.safaricom.co.ke/mpesa/b2b/v1/paymentrequest',

  // Dynamic QRCode
  dynamicQrCode: 'https://api.safaricom.co.ke/mpesa/qrcode/v1/generate',

  // Bill Manager Generic API
  billManagerOptIn: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/optin',
  billManagerSingleInvoicing: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/single-invoicing',
  billManagerBulkInvoicing: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/bulk-invoicing',
  billManagerReconciliation: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/reconciliation',
  billManagerCancelSingleInvoice: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/cancel-single-invoice',
  billManagerCancelBulkInvoice: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/cancel-bulk-invoice',
  billManagerUpdateOptInDetails: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/change-optin-details',
  billManagerUpdateSingleInvoice: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/change-invoice',
  billManagerUpdateBulkInvoices: 'https://api.safaricom.co.ke/v1/billmanager-invoice/v1/billmanager-invoice/change-invoices',
} as const;

export interface DarajaEndpointSet {
  baseUrl: string;
  oauthGenerate: string;
  oauthClientCredentials: string;
  stkPush: string;
  stkPushQuery: string;
  transactionStatus: string;
  accountBalance: string;
  reversal: string;
  c2bRegisterUrlV2: string;
  c2bRegisterUrlV1: string;
  b2cPaymentRequest: string;
  b2bBusinessBuyGoods: string;
  b2bBusinessPayBill: string;
  b2bAccountTopUp: string;
  dynamicQrCode: string;
  billManagerOptIn: string;
  billManagerSingleInvoicing: string;
  billManagerBulkInvoicing: string;
  billManagerReconciliation: string;
  billManagerCancelSingleInvoice: string;
  billManagerCancelBulkInvoice: string;
  billManagerUpdateOptInDetails: string;
  billManagerUpdateSingleInvoice: string;
  billManagerUpdateBulkInvoices: string;
}

/**
 * Resolves the complete set of Safaricom Daraja URLs for the specified environment.
 * Production always uses `https://api.safaricom.co.ke`; Sandbox uses `https://sandbox.safaricom.co.ke`.
 */
export function getDarajaEndpoints(env: DarajaEnvironment): DarajaEndpointSet {
  if (env === 'production') {
    return DARAJA_PRODUCTION_URLS;
  }

  const baseUrl = DARAJA_BASE_URLS.sandbox;
  return {
    baseUrl,
    oauthGenerate: `${baseUrl}${DARAJA_PATHS.oauthGenerate}`,
    oauthClientCredentials: `${baseUrl}${DARAJA_PATHS.oauthClientCredentials}`,
    stkPush: `${baseUrl}${DARAJA_PATHS.stkPush}`,
    stkPushQuery: `${baseUrl}${DARAJA_PATHS.stkPushQuery}`,
    transactionStatus: `${baseUrl}${DARAJA_PATHS.transactionStatus}`,
    accountBalance: `${baseUrl}${DARAJA_PATHS.accountBalance}`,
    reversal: `${baseUrl}${DARAJA_PATHS.reversal}`,
    c2bRegisterUrlV2: `${baseUrl}${DARAJA_PATHS.c2bRegisterUrlV2}`,
    c2bRegisterUrlV1: `${baseUrl}${DARAJA_PATHS.c2bRegisterUrlV1}`,
    b2cPaymentRequest: `${baseUrl}${DARAJA_PATHS.b2cPaymentRequest}`,
    b2bBusinessBuyGoods: `${baseUrl}${DARAJA_PATHS.b2bPaymentRequest}`,
    b2bBusinessPayBill: `${baseUrl}${DARAJA_PATHS.b2bPaymentRequest}`,
    b2bAccountTopUp: `${baseUrl}${DARAJA_PATHS.b2bPaymentRequest}`,
    dynamicQrCode: `${baseUrl}${DARAJA_PATHS.dynamicQrCode}`,
    billManagerOptIn: `${baseUrl}${DARAJA_PATHS.billManagerOptIn}`,
    billManagerSingleInvoicing: `${baseUrl}${DARAJA_PATHS.billManagerSingleInvoicing}`,
    billManagerBulkInvoicing: `${baseUrl}${DARAJA_PATHS.billManagerBulkInvoicing}`,
    billManagerReconciliation: `${baseUrl}${DARAJA_PATHS.billManagerReconciliation}`,
    billManagerCancelSingleInvoice: `${baseUrl}${DARAJA_PATHS.billManagerCancelSingleInvoice}`,
    billManagerCancelBulkInvoice: `${baseUrl}${DARAJA_PATHS.billManagerCancelBulkInvoice}`,
    billManagerUpdateOptInDetails: `${baseUrl}${DARAJA_PATHS.billManagerUpdateOptInDetails}`,
    billManagerUpdateSingleInvoice: `${baseUrl}${DARAJA_PATHS.billManagerUpdateSingleInvoice}`,
    billManagerUpdateBulkInvoices: `${baseUrl}${DARAJA_PATHS.billManagerUpdateBulkInvoices}`,
  };
}
