/**
 * Create or Promote a Super-Admin (Platform Administrator) account.
 * 
 * Usage:
 *   node scripts/set-superadmin.js <email> <password>     Create user (or set password) and make Super-Admin
 *   node scripts/set-superadmin.js <email>                Make existing user a Super-Admin
 *   node scripts/set-superadmin.js <email> --revoke       Revoke Super-Admin status from an email
 *   node scripts/set-superadmin.js list                   List all Super-Admins
 * 
 * Examples:
 *   node scripts/set-superadmin.js hillary@example.com MySecurePassword123
 *   node scripts/set-superadmin.js admin@cycleflow.com
 */

const admin = require('firebase-admin');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env.local') });

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
let privateKey = process.env.FIREBASE_PRIVATE_KEY;

if (privateKey && privateKey.includes('\\n')) {
  privateKey = privateKey.replace(/\\n/g, '\n');
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

const db = admin.firestore();
const auth = admin.auth();

async function main() {
  const args = process.argv.slice(2);
  const commandOrEmail = args[0];
  const secondArg = args[1];
  const isRevoke = args.includes('--revoke');

  if (!commandOrEmail) {
    console.log(`
╔═══════════════════════════════════════════════════════════════════════╗
║                   CYCLEFLOW SUPER-ADMIN MANAGER                       ║
╚═══════════════════════════════════════════════════════════════════════╝

Usage:
  node scripts/set-superadmin.js <email> <password>   Create or update user with password and grant Super-Admin
  node scripts/set-superadmin.js <email>              Grant Super-Admin to existing user
  node scripts/set-superadmin.js <email> --revoke     Revoke Super-Admin status from user
  node scripts/set-superadmin.js list                 List all platform Super-Admins

Examples:
  node scripts/set-superadmin.js me@example.com Pass12345
  node scripts/set-superadmin.js list
    `);
    process.exit(1);
  }

  if (commandOrEmail === 'list') {
    console.log('🔍 Fetching all platform Super-Admins from Firestore...');
    const usersSnap = await db.collection('users').where('isPlatformAdmin', '==', true).get();
    if (usersSnap.empty) {
      console.log('ℹ️ No platform super-admins found in database.');
    } else {
      console.log(`\n👑 Found ${usersSnap.size} Platform Super-Admin(s):`);
      usersSnap.docs.forEach((d) => {
        const u = d.data();
        console.log(` • Email: ${u.email} | Name: ${u.displayName || 'N/A'} | UID: ${d.id}`);
      });
    }
    process.exit(0);
  }

  const targetEmail = commandOrEmail.trim().toLowerCase();
  const password = (secondArg && !secondArg.startsWith('--')) ? secondArg : null;

  console.log(`\n⏳ Processing Super-Admin account for: ${targetEmail}...`);

  try {
    let userRecord;
    let createdNewUser = false;

    try {
      userRecord = await auth.getUserByEmail(targetEmail);
      if (password) {
        console.log(`🔑 Updating password for existing user in Firebase Auth...`);
        userRecord = await auth.updateUser(userRecord.uid, { password });
      }
    } catch (err) {
      if (err.code === 'auth/user-not-found') {
        if (!password) {
          console.error(`❌ User '${targetEmail}' was not found in Firebase Auth.`);
          console.log(`\n💡 To create this user with a password, provide the password as the second argument:`);
          console.log(`   node scripts/set-superadmin.js ${targetEmail} <your_chosen_password>\n`);
          process.exit(1);
        }

        console.log(`✨ Creating new Firebase Auth account for '${targetEmail}'...`);
        userRecord = await auth.createUser({
          email: targetEmail,
          password: password,
          displayName: targetEmail.split('@')[0],
          emailVerified: true,
        });
        createdNewUser = true;
      } else {
        throw err;
      }
    }

    const uid = userRecord.uid;
    const isPlatformAdmin = !isRevoke;

    // Update Firestore User Document
    const userDocRef = db.collection('users').doc(uid);
    await userDocRef.set(
      {
        uid,
        email: targetEmail,
        displayName: userRecord.displayName || targetEmail.split('@')[0],
        isPlatformAdmin,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    console.log(`\n===============================================================`);
    if (isPlatformAdmin) {
      console.log(`🎉 SUCCESS: ${targetEmail} IS NOW A PLATFORM SUPER-ADMIN!`);
      if (createdNewUser || password) {
        console.log(`🔑 Password set successfully.`);
      }
      console.log(`---------------------------------------------------------------`);
      console.log(`🌐 1. Log in at:          http://localhost:3000/login`);
      console.log(`📧    Email:              ${targetEmail}`);
      if (password) {
        console.log(`🔐    Password:           ${password}`);
      }
      console.log(`👑 2. Access Console at:  http://localhost:3000/platform`);
      console.log(`===============================================================\n`);
    } else {
      console.log(`✅ SUCCESS: Revoked Super-Admin status from ${targetEmail}.\n`);
    }

    process.exit(0);
  } catch (error) {
    console.error('❌ Error updating Super-Admin status:', error.message);
    process.exit(1);
  }
}

main().catch(console.error);
