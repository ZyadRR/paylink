const http = require('node:http');
const crypto = require('node:crypto');
const env = process.env;
function send(res, code, body, type='application/json') { res.writeHead(code, {'content-type':type}); res.end(type==='application/json'?JSON.stringify(body):body); }
function read(req){return new Promise((resolve,reject)=>{let s='';req.on('data',d=>s+=d);req.on('end',()=>resolve(s));req.on('error',reject);});}
function jsonServer(port, name, handler){http.createServer(async(req,res)=>{if(req.url==='/health')return send(res,200,{status:'ok',biller:name});try{const raw=await read(req);const body=raw?JSON.parse(raw):{};return handler(req,res,body);}catch(e){return send(res,500,{error:e.message});}}).listen(port,'0.0.0.0');}
jsonServer(4001,'ELECTROCO',(req,res,b)=>{
 if(req.url==='/v2/inquiry')return send(res,200,{reference:'ECO-'+b.accountReference,amountPiasters:12550});
 if(req.url==='/v2/pay')return send(res,200,env.MOCK_ELECTROCO_FAIL==='true'?{status:'FAILED',code:'MOCK_FAILURE',message:'Mock decline'}:{status:'PAID',transactionId:'ECO-TX-'+b.paymentReference});
 if(req.url==='/v2/status')return send(res,200,{status:'PAID',transactionId:'ECO-TX-'+b.paymentReference});
 return send(res,404,{error:'not found'});
});
http.createServer(async(req,res)=>{if(req.url==='/health')return send(res,200,{status:'ok',biller:'AQUACO'});const raw=await read(req);const tag=(n)=>raw.match(new RegExp('<'+n+'>([^<]*)</'+n+'>','i'))?.[1]||'';const action=raw.includes('<Inquiry>')?'Inquiry':raw.includes('<Payment>')?'Payment':'Status';let payload;if(action==='Inquiry')payload='<BillerReference>AQUA-'+tag('accountReference')+'</BillerReference><Amount>42.50</Amount>';else if(action==='Payment')payload=env.MOCK_AQUACO_FAIL==='true'?'<Status>FAILED</Status><Code>MOCK_FAILURE</Code><Message>Mock decline</Message>':'<Status>PAID</Status><TransactionId>AQUA-TX</TransactionId>';else payload='<Status>PAID</Status><TransactionId>AQUA-TX</TransactionId>';send(res,200,'<soap:Envelope><soap:Body><Result>'+payload+'</Result></soap:Body></soap:Envelope>','text/xml');}).listen(4002,'0.0.0.0');
jsonServer(4003,'TOPUPNET',(req,res,b)=>{
 if(req.url==='/inquiry')return send(res,200,{reference:'TOP-'+b.accountReference,amount:'25.00'});
 if(req.url==='/pay')return send(res,200,{status:env.MOCK_TOPUPNET_FINAL_STATUS==='FAILED'?'FAILED':'PENDING',transactionId:'TOP-TX-'+b.paymentReference});
 if(req.url==='/status')return send(res,200,{status:env.MOCK_TOPUPNET_FINAL_STATUS==='FAILED'?'FAILED':'PAID',transactionId:'TOP-TX-'+b.paymentReference});
 return send(res,404,{error:'not found'});
});
