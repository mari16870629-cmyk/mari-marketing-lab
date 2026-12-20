const fs=require('node:fs');
const crypto=require('node:crypto');
function encryptReport(publicJwk,date,report) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Invalid date');
  const publicKey=crypto.createPublicKey({key:publicJwk,format:'jwk'});
  const key=crypto.randomBytes(32),iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(date,'utf8'));
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(report),'utf8'),cipher.final(),cipher.getAuthTag()]);
  const wrapped=crypto.publicEncrypt({key:publicKey,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
  return {date,key:wrapped.toString('base64'),iv:iv.toString('base64'),ciphertext:encrypted.toString('base64')};
}
module.exports={encryptReport};
if(require.main===module){
  const [publicPath,date,inputPath]=process.argv.slice(2);
  const publicJwk=JSON.parse(fs.readFileSync(publicPath,'utf8'));
  const report=JSON.parse(fs.readFileSync(inputPath,'utf8'));
  process.stdout.write(JSON.stringify(encryptReport(publicJwk,date,report)));
}
