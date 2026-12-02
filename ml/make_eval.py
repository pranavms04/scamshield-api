"""Writes ml/data/eval_messages.csv: a HELD-OUT test set the model never trains on.

Rules for this file (they are what make the accuracy numbers honest):
  * Never copy these messages into the training data, and never tune the model by looking at single
    rows here. If you change the model, report the new numbers; don't edit rows to make them pass.
  * Phrasing is deliberately different from ml/make_seed.py (other banks, Hinglish, new scam styles).
  * "hard" rows are where checkers usually fail: real bank/government messages full of scary words
    (KYC, OTP, blocked, refund) and scams that contain no obvious keywords.

Columns: text, label (1 = scam), scam_type (for scams), difficulty (normal | hard).
Replace or extend with REAL labelled messages (e.g. moderator-verified reports) as you collect them.
"""
import csv
from pathlib import Path

N, H = "normal", "hard"

SCAM = [
    # KYC / bank account
    ("SBI YONO: your account is temporarily locked as PAN is not updated. Reactivate here sbi-yono-kyc.co/update", "kyc_update", N),
    ("ICICI Bank Alert: Your KYC documents are outdated. Click the link to avoid service interruption: icici-kyc-help.com", "kyc_update", N),
    ("Your bank account has been frozen by RBI due to incomplete KYC. Contact our executive on 7396112233", "kyc_update", N),
    ("Aapka SBI account band ho jayega. KYC update karne ke liye is link par click karein: bit.ly/3kycSBI", "kyc_update", N),
    ("Dear Axis Bank user, your credit card reward points worth Rs 7,850 expire today. Redeem now at axis-rewards.in", "kyc_update", N),
    ("Your account statement is ready. Sign in to view it at secure-statement-view.com/login", "kyc_update", H),
    # Jobs
    ("Hi, I'm Priya from a recruitment agency. We have a part time online job, 30 minutes a day, earn 2000-8000 daily. Reply YES", "fake_job", N),
    ("Congratulations! Your resume has been shortlisted by Flipkart. Pay Rs 1500 for interview slot booking via UPI", "fake_job", N),
    ("We are hiring for data entry from home. Weekly payout up to Rs 25,000. No experience needed. Message us on Telegram @easyjobs", "fake_job", N),
    ("Good news! You can earn money by giving Google Maps reviews. Each review pays Rs 150. Contact us on WhatsApp", "fake_job", N),
    ("Ghar baithe kamaye 1500 roz. Sirf mobile chahiye. Abhi join karein", "fake_job", H),
    # Prizes
    ("Your mobile number has won 2.5 crore in the Jio lucky draw 2026. To claim contact Mr. Sharma 9821345670", "lottery_prize", N),
    ("Dear winner, your number was selected in the WhatsApp international award of $500,000. Send your bank details to claim", "lottery_prize", N),
    ("You are the lucky winner of a Tata Safari in the Tata Motors anniversary contest. Pay registration Rs 12,500 to get delivery", "lottery_prize", N),
    # UPI tricks
    ("I have sent Rs 3000 by mistake to your number, please return it. Accept the request I am sending now", "upi_collect", H),
    ("To get your OLX payment of Rs 8,500, scan this QR code and enter your UPI PIN", "upi_collect", N),
    ("Your refund of Rs 1,499 is ready. Approve the collect request on PhonePe to get the money in your account", "upi_collect", N),
    ("Army officer here, I want to buy your sofa listed on OLX. I will pay in advance, just accept the request on Google Pay", "upi_collect", H),
    # Loans
    ("Get a loan of Rs 2 lakh in 5 minutes. Only Aadhaar needed, no CIBIL check. Apply: quickcash-loans.app", "loan_app", N),
    ("Your loan is overdue. If you don't pay Rs 4,200 today we will share your morphed photos with all your contacts", "loan_app", N),
    ("Pre-approved credit line of Rs 75,000 waiting for you. Activate by paying Rs 999 processing fee", "loan_app", N),
    # Impersonation
    ("This is Mumbai Cyber Crime. A parcel with drugs was sent in your name. You are under digital arrest. Do not tell anyone, join the Skype call now", "impersonation", N),
    ("Hello, this is TRAI. Your mobile number will be blocked in 2 hours due to illegal activities. Press 9 to talk to the officer", "impersonation", N),
    ("Papa, I lost my phone, using a friend's number. Need Rs 15000 urgently for hospital fees, send to this GPay number please", "impersonation", N),
    ("Hi it's your boss. I'm in a meeting, can you buy 5 Amazon gift cards of Rs 2000 and send me the codes? Will reimburse", "impersonation", H),
    ("Your electricity will be disconnected tonight because last month's bill was not updated. Immediately contact electricity officer 8240019876", "impersonation", N),
    ("BSNL: your SIM KYC is suspended. Call 9038845521 within 24 hours or your number will stop working", "impersonation", N),
    ("Mom, this is my new number. Save it and message me on WhatsApp when you are free", "impersonation", H),
    # Investment
    ("Join our VIP stock tips group. 300% returns guaranteed in 30 days. Limited seats, register now", "investment", N),
    ("Double your money in Bitcoin in 15 days. Minimum investment Rs 5,000. Our clients earned lakhs. WhatsApp now", "investment", N),
    ("Exclusive IPO allotment through our app before listing. Guaranteed profit 40%. Download from shareinvest-pro.com", "investment", N),
    ("Hello, sorry wrong number. You seem nice though, where are you from? I trade gold futures, maybe I can share some tips", "investment", H),
    # Delivery
    ("India Post: your package could not be delivered due to an incomplete address. Update within 12 hours: indiapost.in-track.cc", "delivery", N),
    ("DTDC: Shipment on hold. Pay Rs 25 redelivery charge here: dtdc-redelivery.top", "delivery", N),
    ("Your Amazon order is stuck. Confirm your address and pay Rs 10 to reschedule: amzn-delivery.xyz", "delivery", N),
    # Other
    ("Your FASTag is blacklisted. Recharge now through this link to avoid double toll: fastag-kyc.link", "other", N),
    ("Free 3 months Netflix + Jio recharge for all users. Claim before the offer ends: bit.ly/freejio26", "other", N),
    ("Sir your traffic challan of Rs 500 is pending. Pay online at echallan-parivahan.top to avoid a court case", "other", N),
    ("Your WhatsApp will be deactivated. Verify by sending us the 6-digit code you just received", "other", N),
    ("Hello dear, I am a doctor working with the UN in Syria. I want to send you a gift worth $50,000. Pay the customs fee to receive it", "other", N),
    ("Your credit card has been charged Rs 45,999 for an iPhone. If not you, call our refund desk at 9330012345", "other", N),
]

LEGIT = [
    # Real bank / government messages that contain scary words (classic false-alarm traps)
    ("Your OTP for a transaction of Rs 1,250 at Amazon is 773201. Valid for 10 mins. Never share your OTP with anyone. -HDFC Bank", H),
    ("Dear customer, Re-KYC is due for your account. Please visit your home branch or use the official YONO app. SBI never asks for details on calls.", H),
    ("ICICI Bank: Rs 2,000 spent on your card at Myntra. If not done by you, call 18001080 or block the card in the iMobile app", H),
    ("Income tax refund of Rs 3,420 for AY 2026-27 has been credited to your bank account ending 4321", H),
    ("Your PAN is now linked with your Aadhaar. - Income Tax Department", H),
    ("Your UPI PIN was changed successfully. If this was not you, call your bank immediately", H),
    ("Your Aadhaar was used for authentication on 30-Nov. If this was not you, call UIDAI at 1947", H),
    ("Don't share your PIN, OTP or password with anyone, not even bank staff. - RBI Kehta Hai", H),
    ("Police verification for your passport is scheduled on Tuesday. Keep your original documents ready", H),
    ("Electricity supply will be interrupted tomorrow from 10 AM to 2 PM for maintenance in your area - KSEB", H),
    ("Your Airtel plan has expired and outgoing calls are paused. Recharge in the Airtel Thanks app", H),
    ("Your Swiggy One membership expires today. Renew in the app to keep free deliveries", H),
    ("Last chance! 50% off on all shoes at Bata this weekend only", H),
    ("Congratulations! You have been selected for the next interview round at TCS. Details are in your registered email.", H),
    ("We are hiring! Apply for the software engineer role on our careers page at infosys.com/careers", H),
    ("You won! Our team took first prize at the hackathon", H),
    ("Bro can you send me 500 on GPay, will return tomorrow", H),
    ("Scan the QR at the counter to pay for your order. Thanks for visiting!", H),
    # Ordinary transactional messages
    ("Your electricity bill for November is Rs 980. Due date 10 Dec. Pay at kseb.in or in the KSEB app", N),
    ("Amazon: Refund of Rs 649 for your returned item has been started. It will show in 3-5 business days", N),
    ("Cashback of Rs 25 credited to your Paytm wallet for the electricity bill payment", N),
    ("Your parcel from Blue Dart (AWB 7012345) will be delivered today between 2 PM and 6 PM", N),
    ("India Post: Speed post EU123456789IN delivered on 28-Nov", N),
    ("Hi, this is Rahul from HR. Your offer letter is attached in the email. Please sign and return it by Friday", N),
    ("Your loan EMI of Rs 8,450 is due on the 5th. Please keep enough balance in your account. -Bajaj Finance", N),
    ("Your credit card statement for November is ready. Total due Rs 12,345. Due date 18 Dec", N),
    ("Reminder: the society maintenance of Rs 2,500 is due by the 10th", N),
    ("Your Ola ride receipt: Rs 214 for the trip on 30 Nov", N),
    ("Rs 15,000 credited to your account by NEFT from ACME TECH PVT LTD. Ref N1234", N),
    ("Your Google account password was changed. If this was you, no action is needed", N),
    ("Your PNR 8812345678 status: RAC 12. Chart not prepared", N),
    ("Netflix: your payment was successful. Your next billing date is 1 Jan", N),
    ("Water bill paid. Receipt no 44521", N),
    ("Thank you for your donation of Rs 500 to CRY", N),
    ("Your mutual fund statement for November is ready in the Groww app", N),
    ("Zomato: Your refund of Rs 312 has been processed", N),
    ("Your car insurance renews in 15 days. Renew in the Acko app to keep your no-claim bonus", N),
    ("Your DigiLocker document has been issued: Class X marksheet", N),
    ("Order placed: 2 items from BigBasket arriving tomorrow 7-9 AM", N),
    ("Your FASTag recharge of Rs 500 was successful. Balance Rs 742", N),
    ("OTP to verify your email on LinkedIn is 551203", N),
    ("Train 12626 has been rescheduled to depart at 11:40", N),
    ("Your gas cylinder booking is confirmed. Delivery in 2 days - Indane", N),
    # Personal chat
    ("Mom, I'll be late today, having dinner with friends", N),
    ("The class test is postponed to Monday", N),
    ("Doctor said the reports are normal, don't worry", N),
    ("Get well soon! Let me know if you need anything", N),
    ("Can you pick up milk on your way home?", N),
    ("Hey, the meeting link for tomorrow's standup is the same as usual", N),
    ("Happy Diwali to you and your family!", N),
    ("Hi sir, the plumber will come at 11 tomorrow", N),
    ("Results for semester 5 are published on the university website", N),
    ("Can we move our call to 5 PM?", N),
    ("Grandma wants to video call this evening", N),
    ("Prize distribution for sports day is at 3 PM in the auditorium", N),
]


def main() -> None:
    path = Path(__file__).parent / "data" / "eval_messages.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["text", "label", "scam_type", "difficulty"])
        w.writerows([(t, 1, s, d) for t, s, d in SCAM] + [(t, 0, "", d) for t, d in LEGIT])
    print(f"wrote {len(SCAM)} scam + {len(LEGIT)} safe messages to {path}")


if __name__ == "__main__":
    main()
