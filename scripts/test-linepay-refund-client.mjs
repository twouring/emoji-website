import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createClient}=require('../lib/linepay-offline');

test('門市付款退款使用原收款訂單號、原環境與明確金額，保留長交易號精度',async()=>{
  let call;
  const env={LINEPAY_OFFLINE_ENABLED:'1',LINEPAY_OFFLINE_ENV:'sandbox',LINEPAY_OFFLINE_CHANNEL_ID:'123456',LINEPAY_OFFLINE_CHANNEL_SECRET:'test',LINEPAY_OFFLINE_V2_APPROVED:'1'};
  const api=createClient({env,fetcher:async(url,options)=>{call={url,options};return {ok:true,text:async()=>'{"returnCode":"0000","info":{"refundTransactionId":2026121901234567890}}'};}});
  const result=await api.refund({id:'lp_order/1',amount:300,mode:'sandbox',channel:'123456'},300);
  assert.equal(call.url,'https://sandbox-api-pay.line.me/v2/payments/orders/lp_order%2F1/refund');
  assert.equal(call.options.method,'POST');
  assert.deepEqual(JSON.parse(call.options.body),{refundAmount:300});
  assert.equal(result.info.refundTransactionId,'2026121901234567890');
});

test('退款禁止跨環境或變更收款帳號，也禁止無效金額',async()=>{
  const env={LINEPAY_OFFLINE_ENABLED:'1',LINEPAY_OFFLINE_ENV:'sandbox',LINEPAY_OFFLINE_CHANNEL_ID:'123456',LINEPAY_OFFLINE_CHANNEL_SECRET:'test',LINEPAY_OFFLINE_V2_APPROVED:'1'};
  let calls=0;const api=createClient({env,fetcher:async()=>{calls++;throw Error('不應送出');}});
  await assert.rejects(api.refund({id:'lp_1',amount:300,mode:'production',channel:'123456'},300));
  await assert.rejects(api.refund({id:'lp_1',amount:300,mode:'sandbox',channel:'999999'},300));
  await assert.rejects(api.refund({id:'lp_1',amount:300,mode:'sandbox',channel:'123456'},301));
  await assert.rejects(api.refund({id:'lp_1',amount:300,mode:'sandbox',channel:'123456'},0));
  assert.equal(calls,0);
});
