// Code signing for Windows. Signing is what stops Windows from blocking the download
// ("Windows protected your PC" or a Smart App Control block). It needs a certificate issued
// to the publisher by a certificate authority; nothing in this repository can stand in for one.
//
// Two ways are supported, picked by which environment variables are set:
//
//  1. A certificate file (.pfx / .p12), signed with osslsigncode (apt-get install osslsigncode):
//       OM_SIGN_PFX       path to the .pfx file
//       OM_SIGN_PASSWORD  its password
//  2. A custom command, for cloud or hardware-token signing (Azure Trusted Signing, SSL.com eSigner,
//     DigiCert KeyLocker and the like). The file path is added as the last argument:
//       OM_SIGN_COMMAND   for example: "signtool sign /fd SHA256 /tr http://timestamp.acs.microsoft.com /td SHA256 /dlib ... /dmdf ..."
//
// Never commit a certificate or its password. Set these in the shell or in the build server's secrets.
import fs from 'node:fs';
import { execFileSync, execSync } from 'node:child_process';

const TIMESTAMP = process.env.OM_SIGN_TIMESTAMP || 'http://timestamp.digicert.com';

export function canSign() { return !!(process.env.OM_SIGN_COMMAND || (process.env.OM_SIGN_PFX && fs.existsSync(process.env.OM_SIGN_PFX))); }

export function sign(file) {
  if (process.env.OM_SIGN_COMMAND) { execSync(`${process.env.OM_SIGN_COMMAND} "${file}"`, { stdio: 'inherit' }); return; }
  const tmp = file + '.signed';
  const args = ['sign', '-pkcs12', process.env.OM_SIGN_PFX, '-h', 'sha256', '-n', 'GoSeek Offline Maps', '-i', 'https://github.com/JTGVentures', '-in', file, '-out', tmp];
  if (process.env.OM_SIGN_PASSWORD) args.splice(3, 0, '-pass', process.env.OM_SIGN_PASSWORD);
  if (TIMESTAMP !== 'none') args.splice(args.length - 4, 0, '-ts', TIMESTAMP);
  execFileSync('osslsigncode', args, { stdio: 'inherit' });
  fs.renameSync(tmp, file);
  console.log('signed', file);
}
