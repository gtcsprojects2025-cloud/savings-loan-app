import Login from "../models/login.js";
import Register from "../models/register.js";
import otpGenerator from "otp-generator";
import nodemailer from "nodemailer"
import OTP from "../models/otp.js";
import AdminLogin from "../models/adminLogin.js";
//import { SHA256 } from "crypto-js";


import dotenv from 'dotenv';
import { sendMail, sendSMSNG } from "./sendGrid.js";
import { triggerMemberRegisteredWebhook, triggerOtpGeneratedWebhook } from "./webhook.js";
dotenv.config();
 // Send OTP via email (or SMS)
  const transporter = nodemailer.createTransport({
    secure:true,
    host: 'smtp.gmail.com',
    port:465,
    requireTLS:true,
    logger: true,
    debug:true,
    auth: {
      user: 'rolandmario2@gmail.com',
      pass: 'nnlykezsxuhyibbp',
    },
  tls: {
    rejectUnauthorized: false
  }

  });






export async function registerMember(req, res) {
  const emailBody = `
<div>
<p>
Your GTCS membership registration was succesfull. Your registered email is:
</p>
<p>${req.body.email}</p>

<h2>REVIEW YOUR ACCOUNT DETAILS</h2>
<p>
  1) log in to your account <a href="https://gtcooperative.com">Login</a> using the email address you registered and the default password of 12345678 
  2) After logging in, Click on the "profile" tab to review your account details and click "edit". After reviewing your account details, click "save" to update your profile.
</p>

<h2>CHANGE YOUR PASSWORD</h2>
<p> Click the link below to create your password</p>
<a href="https://gtcooperative.com/forgotpasswordpage"> Change your password</a>

<h2> DOWNLOAD THE GTCS APP</h2>
<p>The app is where you will see your savings, loans and statements, receive notices and manage your membership. Here is how to set it up.</p>
<p> Download the GTCS App from the Google Play Store using the link below.</p>

<a href="https://play.google.com/store/apps/details?id=com.gtcooperative.app&pcampaignid=web_share">Download the GTCS App</a>
<p>Once you have downloaded the app, log in using your registered email and the password you created.</p>
<p></p>
<h2>NEED HELP?</h2>
<p>If  does not work, reply to this email or call +234 701 187 1220 and we will attend to your request.</p>
<p>Thank you for being a valued member of GTCS.</p>
<p>GTCS Support Team</p>
</div>
`
    const newMember ={title:req.body.title, firstName:req.body.firstName,
           lastName:req.body.lastName, otherNames:req.body.otherNames,
           DOB:req.body.DOB, email:req.body.email, password:req.body.password,
           phoneNo:req.body.phoneNo, phoneNo2:req.body.phoneNo2,
           NIN:req.body.NIN, BVN:req.body.BVN, residentialAddress:req.body.residentialAddress,
           residentialState:req.body.residentialState, officeAddress:req.body.officeAddress,
           referenceName:req.body.referenceName, referencePhoneNo:req.body.referencePhoneNo,
           nextOfKin:req.body.nextOfKin, nextOfKinPhone:req.body.nextOfKinPhone}

      const mailOptions = {
        from: '"GTCS SUPPORT" <rolandmario2@gmail.com>',
        to: req.body.email,
        subject: 'GTCS Member Registration',
        html: emailBody // `Your GTCS membership registration was succesfull. Your logins: email: ${req.body.email}, password: ${req.body.password}`,
    };

    try {
        const emailExists = await Register.findOne({phoneNo: req.body.phoneNo})
        console.log("Member Already exists", emailExists)
        if(emailExists){
            
            res.status(400).json({ message: 'user with this email already exist try another email' });
        }else{
         const memberRecords = new Register(newMember);
         await memberRecords.save();
        //  await transporter.sendMail(mailOptions);

        // The SendGrid welcome email is still sent. The n8n webhook is fired
        // alongside it (not before/after) so a slow automation cannot add to the
        // registration response time, and a failed one cannot break signup.
        await Promise.allSettled([
          sendMail(req.body.email, 'GTCS Member Registration', 'Registration Successfull', emailBody),
          triggerMemberRegisteredWebhook(memberRecords),
        ]);
        res.status(200).json({message: 'Member registration successfull'})
        }

    } catch (error) {
        console.log("An error occured when trying to regiter member", error)
        res.status(501).json({message: 'server error try again later'})
    }
}

export async function memberLogin(req, res){
    try {
       if(req.body.email){
               const user = await Register.findOne({email: { $regex: `^${req.body.email}$`, $options: 'i' }});
            if(!user){
                res.status(403).json({ message: 'User NOT found!' });
            }else{
              console.log("password", user.password, req.body.password)
                if (user.password=== String(req.body.password)) {
                console.log("Login successful:");
                res.status(200).json({ message: 'Login was successful!' });
                } else {
                res.status(405).json({ message: 'Wrong login credentials!' });
                }
            }
       }else if(req.body.phoneNo){
            const user = await Register.findOne({phoneNo: req.body.phoneNo });
            if(!user){
                res.status(403).json({ message: 'User NOT found!' });
            }else{
              console.log("password", user.password, req.body.password)
                if (user.password=== String(req.body.password)) {
                console.log("Login successful:");
                res.status(200).json({ message: 'Login was successful!' });
                } else {
                  console.log("Wrong credentials")
                res.status(405).json({ message: 'Wrong login credentials!' });
                }
            }
       }else{
        console.log("login cred required")
        res.status(400).json({message: 'login credentials required!'})
       }



    } catch (error) {
        res.status(503).json({ message: 'Server Error. Contact Admin' });
        console.log("Server issues: ", error)
    }

}

export async function generateOTP(req, res){
  console.log('generating otp....')
    try {
  const email = req.body.email?.trim().toLowerCase();

  if (!email) return res.status(400).json({ error: 'Email is required' });

  const otp = otpGenerator.generate(6, {
    upperCaseAlphabets: false,
    specialChars: false,
  });
console.log("otp :", otp)
  // Send OTP via email (or SMS)
 const transporter = nodemailer.createTransport({
    secure:true,
    host: 'smtp.gmail.com',
    port:465,
    requireTLS:true,
    logger: true,
    debug:true,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  tls: {
    rejectUnauthorized: false
  }

  });
    const mailOptions = {
    from: '"GTCS SUPPORT" <rolandmario2@gmail.com>',
    to: email,
    subject: 'Your OTP Code',
    text: `Your OTP is: ${otp}`,
  };

/* function sendMail(to, sub, msg){
   transporter.sendMail({
      to: to,
      subject: sub,
      html:msg
    })
  }*/

   const otpRec = {email, otp}
   const newOTP = new OTP(otpRec)
  
    await transporter.sendMail(mailOptions);
    
    await OTP.deleteMany({ email }); // Clear stale OTPs for this email before saving a new one
    await newOTP.save();

    // Look the member up so the n8n workflow can personalise the OTP message
    // (WhatsApp/SMS need a name + phone number). An unknown email is fine -
    // password reset OTPs can be requested before a profile is loaded.
    let member = null;
    try {
      member = await Register.findOne({ email: { $regex: `^${email}$`, $options: 'i' } }).lean();
    } catch (lookupError) {
      console.log('Could not load member for OTP webhook:', lookupError.message);
    }

    // Fire the n8n OTP notification the same way registration and transaction
    // alerts do: wrapped in allSettled so a slow or broken automation can never
    // fail or throw out of the OTP request.
    await Promise.allSettled([
      triggerOtpGeneratedWebhook({ email, otp, member, otpRecord: newOTP }),
    ]);

    res.status(200).json({ message: 'OTP sent successfully'}); // Don't send OTP in production!
    
  } catch (error) {
    console.log('Failed to send OTP:', error);
    res.status(500).json({ error: 'Failed to send OTP' });
  }
}

export async function verifyOTP(req, res) {
  try {
    const email = req.body.email?.trim().toLowerCase();
    const { otp } = req.body;

    // Filter for active (non-expired) OTP records
    const user = await OTP.findOne({
      email: { $regex: `^${email}$`, $options: 'i' },
      otp,
      createdAt: { $gt: new Date(Date.now() - 15 * 60 * 1000) } // 15 minutes expiry
    });

    if (!user) {
      return res.status(403).json({ message: 'User has NOT requested OTP!' });
    }

    if (user.otp === otp) {
      console.log("OTP Verification successful:");
      // Mark the SPECIFIC verified OTP record as verified
      await OTP.updateOne(
        { _id: user._id },
        { $set: { verified: true } }
      );
      return res.status(200).json({ message: 'OTP verification  was successful!' });
    } else {
      return res.status(400).json({ message: 'Wrong OTP!' });
    }
  } catch (error) {
    console.log("Server issues: ", error);
    return res.status(503).json({ message: 'Server Error. Contact Admin' });
  }
}


// update your forgotten password

export async function updatePassword(req, res) {
    try {
      const email = req.body.email?.trim().toLowerCase();

      // First verify that OTP was verified for this email (and is not expired - within last 15 minutes)
      const otpRecord = await OTP.findOne({
        email: { $regex: `^${email}$`, $options: 'i' },
        verified: true,
        createdAt: { $gt: new Date(Date.now() - 15 * 60 * 1000) } // 15 minutes expiry
      });

      if (!otpRecord) {
        return res.status(403).json({ message: 'OTP verification required before password update' });
      }

      const updatedUser = await Register.updateOne(
        { email: { $regex: `^${email}$`, $options: 'i' } },           // Filter - case insensitive
        { $set: { password: req.body.password } } );

      // Use matchedCount to determine user existence.
      // modifiedCount is 0 when the password is unchanged (no-op $set), which is still a success.
      if (updatedUser.matchedCount === 0) {
        return res.status(404).json({ message: 'User not found' });
      }

      // Clean up the used OTP record
      await OTP.deleteOne({ _id: otpRecord._id });
      res.status(200).json({ message: 'password updated successfully!' });

    } catch (error) {
      console.error('Error updating password:', error);
      res.status(500).json({ message: 'Error updating user' });
    }
}


export async function getUser(req, res) {
  try {
    const email = req.query.email;
    console.log("params:", email)
    const userExist = await Register.findOne({email: email});
    if(!userExist) return res.status(400).json({error: "User does not exist"});
    res.status(200).json({userExist})
  } catch (error) {
    res.status(500).json({error: "Server issue try again"})
    console.log("server error: ", error)
  }
}

export async function getAllUsers(req, res) {
  try {
    const allUsers = await Register.find({})
    if(!allUsers) res.status(400).json({message: "User member found on the database"})
    res.status(200).json(allUsers)
  } catch (error) {
    res.status(500).json({error: "server error try again or contact admin"})
  }
}


export async function updateUserRecords(req, res) {
  try {
    const updatedUser = await Register.updateOne(
      { email: req.body.email }, // Filter
      {
        $set: {
          title: req.body.title,
          firstName: req.body.firstName,
          lastName: req.body.lastName,
          otherNames: req.body.otherNames,
          DOB: req.body.DOB,
          phoneNo: req.body.phoneNo,
          phoneNo2: req.body.phoneNo2,
          BVN: req.body.BVN,
          NIN: req.body.NIN,
          residentialAddress: req.body.residentialAddress,
          residentialState: req.body.residentialState,
          officeAddress: req.body.officeAddress,
          referenceName: req.body.referenceName,
          referencePhoneNo: req.body.referencePhoneNo,
          nextOfKin: req.body.nextOfKin,
          nextOfKinPhone: req.body.nextOfKinPhone,

        }
      }
    );

    if (updatedUser.modifiedCount === 0) {
      return res.status(404).json({ message: 'User not found or no changes made' });
    }

    res.status(200).json({ message: 'User records updated successfully!' });
  } catch (error) {
    res.status(500).json({ message: 'Error updating user', error: error.message });
  }
}


export async function adminLogin(req, res){
    try {
       console.log({email: req.body.email, password:req.body.password})
       const user = await AdminLogin.findOne({email: req.body.email?.trim()});
            if(!user){
                res.status(403).json({ message: 'User NOT found!' });
            }else{
              console.log("password", user.password, req.body.password)
                if (user.password=== String(req.body.password)) {
                console.log("Login successful:");
                res.status(200).json({ message: 'Login was successful!' });
                } else {
                res.status(405).json({ message: 'Wrong login credentials!' });
                }
            }


    } catch (error) {
        res.status(503).json({ message: 'Server Error. Contact Admin' });
        console.log("Server issues: ", error)
    }

}