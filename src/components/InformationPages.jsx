import { useState } from 'react'
import { normalizeIndianPhone } from '../services/phoneAuth.js'
import { createContactEnquiryMessage, createSupplierRegistrationMessage, createWhatsAppUrl, NAVIRA_CONTACTS } from '../services/whatsappMessages.js'
import './InformationPages.css'

const pageCopy = {
  en: {
    draftLabel: 'Business review required',
    help: {
      eyebrow: 'Buyer support', title: 'Help and contact', intro: 'Use Navira to review available produce, choose a listed purchase unit, and confirm the order details shown at checkout. Signed-in buyers can review order status from My orders.',
      supportNotice: 'This form does not send or store your message. Opening a recipient link shares the prepared text with WhatsApp; the recipient is not messaged unless you press Send in WhatsApp.', contactTitle: 'Contact Navira', contactIntro: 'Reach us by phone or WhatsApp.', callUs: 'Call us', whatsapp: 'WhatsApp', formTitle: 'Contact form', name: 'Your name', phone: 'Phone (optional if email is provided)', email: 'Email (optional if phone is provided)', topic: 'Topic', topicPlaceholder: 'Choose a topic', message: 'How can we help?', submit: 'Prepare WhatsApp enquiry', resetForm: 'Reset form', contactRequired: 'Enter a phone number or email address.', messageReady: 'Your WhatsApp enquiry is ready. Nothing has been sent or saved.', manualSendNote: 'Opening a recipient link shares this prepared message with WhatsApp. The recipient is not messaged unless you press Send in WhatsApp.', sendToRecipient: 'Send enquiry to',
      topics: ['Order change or cancellation', 'Damaged or missing produce', 'Delivery issue', 'Payment question', 'Other'], faqTitle: 'Frequently asked questions', faqs: [
        ['Can I change or cancel an order?', 'Changes are not guaranteed after an order is submitted. Use the WhatsApp contact links to prepare a request, then press Send in WhatsApp; this form does not submit it for you.'],
        ['What should I do about damaged or missing produce?', 'Keep the order details and note which items are affected. You can prepare a message using the WhatsApp links; it is sent only if you press Send in WhatsApp.'],
        ['What if my delivery is delayed or the address is not serviceable?', 'Check the order status in My orders. Delivery availability and windows depend on the address and checkout options. You can contact Navira through WhatsApp and manually send a follow-up.'],
        ['Which payment methods are available?', 'Use the methods presented at checkout. The order record shows the selected method and payment status; do not send payment credentials through this form.'],
      ],
    },
    supplier: {
      eyebrow: 'Supplier application', title: 'Register as a supplier', intro: 'Navira is interested in hearing from farmers, mandi traders, wholesalers, and other legitimate produce suppliers serving Agra.',
      reviewNote: 'This application is not an offer, approval, or guarantee of onboarding. Details are not sent or saved by this form. Opening a recipient link shares the prepared message with WhatsApp; the recipient is not messaged unless you press Send there.', name: 'Supplier or business name', contact: 'Contact person', phone: 'Phone', email: 'Email (optional)', type: 'Supplier type', chooseType: 'Choose a supplier type', types: ['Farmer or farmer group', 'Mandi trader', 'Wholesaler', 'Producer organisation', 'Other legitimate supplier'], location: 'Location (city, district, state)', categories: 'Produce categories', categoryHint: 'Choose all that apply.', categoryValues: ['Vegetables', 'Fruit', 'Leafy greens', 'Roots and tubers', 'Other produce'], description: 'Short description of your supply', descriptionHint: 'Include produce, seasonality, and how you currently supply. Do not include bank details or identity documents.', submit: 'Prepare WhatsApp message', resetForm: 'Reset form', categoryRequired: 'Choose at least one produce category.', messageReady: 'Your WhatsApp registration message is ready. Nothing has been sent or saved.', manualSendNote: 'Opening a recipient link shares this prepared message with WhatsApp. The recipient is not messaged unless you press Send in WhatsApp.', sendToRecipient: 'Send registration to',
    },
    legal: {
      terms: { title: 'Terms of Service', intro: 'These draft terms describe basic use of Navira’s B2B produce procurement website. Glacier Farm Private Limited must review and approve them before publication.', sections: [
        ['Accounts and access', 'Keep account details accurate, protect your sign-in credentials, and use only accounts you are authorised to access. Tell the business if you believe an account has been used without permission.'],
        ['Order information', 'Check product, purchase unit, quantity, delivery address, delivery window, and payment method before confirming. You are responsible for providing an address and recipient details that can be used for delivery.'],
        ['Availability and prices', 'Catalogue availability and prices come from current product records and may change. Product availability, quantities, prices, and order acceptance are subject to validation by Navira during order processing; the order record shows its saved item details and status.'],
        ['Order submission and changes', 'Submitting checkout creates an order request with a status shown in the account. Do not assume an order is accepted for fulfilment until its status indicates the business has confirmed it. Changes or cancellation requests are not guaranteed. A working support destination still needs to be configured.'],
        ['Misuse', 'Do not interfere with the website, submit false or unauthorised information, attempt to access another buyer’s data, or use the service for unlawful activity.'],
      ] },
      privacy: { title: 'Privacy Policy', intro: 'This draft describes data flows visible in the current application code. Glacier Farm Private Limited must verify the live configuration, retention practices, and service providers before publication.', sections: [
        ['Information used', 'Buyer registration currently uses email and password and records a full name in the authentication profile. Delivery address forms collect the recipient name, phone number, address, and default-address choice. Orders store the selected address snapshot, items, quantities, prices, payment method, and status. Authenticated product requests may also be submitted and stored.'],
        ['Phone and messaging', 'A phone one-time-password flow and an SMS function are present in the code, including a 2Factor provider integration, but the current sign-in screen selects email/password. Confirm whether phone verification and the SMS provider are enabled in the live project before relying on this description.'],
        ['How data is processed and shared', 'The browser connects to the configured Supabase project for authentication and application data. Data is processed to provide accounts, catalogue, order, address, and product-request features. The repository does not establish the project region, complete subprocessors, or all retention terms; the company must confirm those details. Product image URLs use Supabase Storage.'],
        ['Browser storage, fonts, and analytics', 'Supabase authentication is configured to persist buyer sessions in the browser. The selected language is stored in local browser storage, and checkout retry/idempotency details are stored in session storage. The stylesheet requests fonts from Google Fonts, so browsers contact Google to retrieve those font files. No third-party analytics integration was found in the inspected frontend code; confirm the deployed site and hosting configuration before publication.'],
        ['Security and retention', 'Access to buyer data depends on Supabase authentication, database permissions, and row-level security. The frontend uses a publishable key; it does not contain a service-role key. This review does not verify every live policy, encryption configuration, security control, retention schedule, or regulatory compliance claim.'],
        ['Your choices and privacy requests', 'The app provides controls to manage saved delivery addresses, but no account-deletion or privacy-request workflow was found. Contact forms do not send or store messages. Opening a WhatsApp recipient link shares the prepared message with WhatsApp; the recipient is not messaged unless you press Send in WhatsApp. Configure a monitored privacy contact and document retention/deletion procedures before publication.'],
      ] },
      refund: { title: 'Refund Policy', intro: 'Draft for business-owner approval. Fresh-produce quality and payment handling must be reviewed against actual operating procedures before this policy is published.', sections: [
        ['Quality, missing items, and quantity differences', 'If produce appears damaged, an item is missing, or the delivered quantity differs from the order, keep the order details and note the affected item and quantity. Photos may help the review, but do not submit them through this page because its form is not connected.'],
        ['Review and outcome', 'Reports should be reviewed against the saved order and available delivery information. A refund, replacement, or other adjustment is not guaranteed by this draft; the business must define eligibility, evidence requirements, and approval authority.'],
        ['Payment handling', 'The application records the selected payment method and order payment status. It does not define a refund timeline or guarantee how a payment provider will process a refund. The business must approve these details and configure a working support destination.'],
        ['How to report an issue', 'The contact form does not send or store submissions. It can prepare a WhatsApp message for you to review and send manually. The business must approve the reporting process before asking buyers to rely on it.'],
      ] },
      delivery: { title: 'Delivery Policy', intro: 'Draft for business-owner approval. The website is presented for Agra; actual serviceability depends on the delivery address and current operations.', sections: [
        ['Availability and order acceptance', 'Catalogue availability can change. Checkout asks buyers to select an available delivery address and a displayed delivery window (currently “morning” or “later”). An order is submitted with a status; check My orders for its current status rather than assuming fulfilment is confirmed.'],
        ['Coverage and charges', 'Do not assume delivery outside areas the business has confirmed as serviceable. Any delivery and handling charges are determined by the order configuration and shown in the order summary; this policy does not state an amount or promise coverage beyond Agra.'],
        ['Receiving produce', 'Arrange for the named recipient to be available at the submitted address during the selected window. Check items and quantities when received and retain the order details if something is missing or differs.'],
        ['Delays and discrepancies', 'A selected window is not an exact delivery-time commitment. Delays can occur; the business must define how buyers will be notified and how to report a delay. The contact form prepares a WhatsApp message but does not send or store it; the buyer must review it and press Send in WhatsApp.'],
      ] },
    },
  },
  hi: {
    draftLabel: 'व्यवसाय की समीक्षा आवश्यक',
    help: {
      eyebrow: 'खरीदार सहायता', title: 'मदद और संपर्क', intro: 'Navira पर उपलब्ध सामान देखें, सूची में दी गई इकाई चुनें और चेकआउट में ऑर्डर की जानकारी जाँचें। लॉग इन खरीदार “मेरे ऑर्डर” में स्थिति देख सकते हैं।',
      supportNotice: 'यह फ़ॉर्म संदेश न भेजता है न सेव करता है। प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है; WhatsApp में भेजें दबाने तक प्राप्तकर्ता को संदेश नहीं भेजा जाता।', contactTitle: 'Navira से संपर्क करें', contactIntro: 'फ़ोन या WhatsApp से हमसे संपर्क करें।', callUs: 'हमें कॉल करें', whatsapp: 'WhatsApp', formTitle: 'संपर्क फ़ॉर्म', name: 'आपका नाम', phone: 'फ़ोन (ईमेल देने पर वैकल्पिक)', email: 'ईमेल (फ़ोन देने पर वैकल्पिक)', topic: 'विषय', topicPlaceholder: 'विषय चुनें', message: 'हम आपकी कैसे मदद करें?', submit: 'WhatsApp पूछताछ तैयार करें', resetForm: 'फ़ॉर्म रीसेट करें', contactRequired: 'फ़ोन नंबर या ईमेल भरें।', messageReady: 'आपका WhatsApp संदेश तैयार है। कुछ भी भेजा या सेव नहीं हुआ है।', manualSendNote: 'प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है। WhatsApp में भेजें दबाने तक प्राप्तकर्ता को संदेश नहीं भेजा जाता।', sendToRecipient: 'इस नंबर पर पूछताछ भेजें',
      topics: ['ऑर्डर बदलना या रद्द करना', 'खराब या गायब सामान', 'डिलीवरी की समस्या', 'भुगतान का सवाल', 'अन्य'], faqTitle: 'अक्सर पूछे जाने वाले सवाल', faqs: [
        ['क्या मैं ऑर्डर बदल या रद्द कर सकता/सकती हूँ?', 'ऑर्डर भेजने के बाद बदलाव की गारंटी नहीं है। WhatsApp लिंक से अनुरोध तैयार करें और WhatsApp में स्वयं भेजें; फ़ॉर्म अपने-आप अनुरोध नहीं भेजता।'],
        ['खराब या गायब सामान के बारे में क्या करें?', 'ऑर्डर की जानकारी रखें और प्रभावित सामान नोट करें। WhatsApp संदेश तैयार किया जा सकता है; वह तभी भेजा जाएगा जब आप WhatsApp में भेजें दबाएँगे।'],
        ['डिलीवरी देर से हो या पता सेवा क्षेत्र में न हो तो?', '“मेरे ऑर्डर” में स्थिति देखें। डिलीवरी की उपलब्धता और समय पता तथा चेकआउट विकल्पों पर निर्भर हैं। WhatsApp से संपर्क कर संदेश स्वयं भेजें।'],
        ['कौन-से भुगतान तरीके उपलब्ध हैं?', 'चेकआउट में दिखाए गए तरीके चुनें। ऑर्डर में चुना गया तरीका और भुगतान स्थिति दिखाई जाती है। इस फ़ॉर्म में भुगतान की जानकारी न भेजें।'],
      ],
    },
    supplier: {
      eyebrow: 'आपूर्तिकर्ता आवेदन', title: 'आपूर्तिकर्ता के रूप में आवेदन करें', intro: 'Navira आगरा में सेवा देने वाले किसानों, मंडी व्यापारियों, थोक विक्रेताओं और अन्य वैध उपज आपूर्तिकर्ताओं से जानकारी लेना चाहता है।',
      reviewNote: 'यह आवेदन स्वीकृति या व्यवसाय से जुड़ने की गारंटी नहीं है। यह फ़ॉर्म जानकारी नहीं भेजता या सेव नहीं करता। प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है; WhatsApp में भेजें दबाने तक प्राप्तकर्ता को संदेश नहीं भेजा जाता।', name: 'आपूर्तिकर्ता या व्यवसाय का नाम', contact: 'संपर्क व्यक्ति', phone: 'फ़ोन', email: 'ईमेल (वैकल्पिक)', type: 'आपूर्तिकर्ता का प्रकार', chooseType: 'प्रकार चुनें', types: ['किसान या किसान समूह', 'मंडी व्यापारी', 'थोक विक्रेता', 'उत्पादक संगठन', 'अन्य वैध आपूर्तिकर्ता'], location: 'स्थान (शहर, ज़िला, राज्य)', categories: 'उपज की श्रेणियाँ', categoryHint: 'लागू सभी विकल्प चुनें।', categoryValues: ['सब्ज़ियाँ', 'फल', 'हरी सब्ज़ियाँ', 'कंद-मूल', 'अन्य उपज'], description: 'आपूर्ति का संक्षिप्त विवरण', descriptionHint: 'उपज, मौसम और मौजूदा आपूर्ति तरीके के बारे में बताएँ। बैंक जानकारी या पहचान दस्तावेज़ न दें।', submit: 'WhatsApp संदेश तैयार करें', resetForm: 'फ़ॉर्म रीसेट करें', categoryRequired: 'कम-से-कम एक उपज श्रेणी चुनें।', messageReady: 'आपका WhatsApp पंजीकरण संदेश तैयार है। कुछ भी भेजा या सेव नहीं हुआ है।', manualSendNote: 'प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है। WhatsApp में भेजें दबाने तक प्राप्तकर्ता को संदेश नहीं भेजा जाता।', sendToRecipient: 'इस नंबर पर पंजीकरण भेजें',
    },
    legal: {
      terms: { title: 'सेवा की शर्तें', intro: 'ये मसौदा शर्तें Navira के B2B उपज खरीद वेबसाइट के सामान्य उपयोग के बारे में हैं। प्रकाशित करने से पहले Glacier Farm Private Limited को इनकी समीक्षा और स्वीकृति देनी होगी।', sections: [
        ['खाता और पहुँच', 'खाते की जानकारी सही रखें, लॉग इन विवरण सुरक्षित रखें और केवल उन्हीं खातों का उपयोग करें जिन्हें इस्तेमाल करने की अनुमति है। अनधिकृत उपयोग का संदेह हो तो व्यवसाय को बताएँ।'],
        ['ऑर्डर की जानकारी', 'पुष्टि से पहले उत्पाद, खरीद इकाई, मात्रा, डिलीवरी पता, समय और भुगतान तरीका जाँचें। डिलीवरी योग्य पता और प्राप्तकर्ता की जानकारी देना आपकी ज़िम्मेदारी है।'],
        ['उपलब्धता और कीमत', 'उपलब्धता और कीमत मौजूदा उत्पाद रिकॉर्ड से आती हैं और बदल सकती हैं। उत्पाद की उपलब्धता, मात्रा, कीमत और ऑर्डर की स्वीकृति, ऑर्डर प्रोसेसिंग के दौरान Navira के सत्यापन के अधीन हैं; ऑर्डर रिकॉर्ड में सेव की गई वस्तु जानकारी और स्थिति दिखाई जाती है।'],
        ['ऑर्डर और बदलाव', 'चेकआउट से ऑर्डर अनुरोध बनता है और उसकी स्थिति खाते में दिखाई जाती है। जब तक स्थिति व्यवसाय की पुष्टि न दिखाए, ऑर्डर को स्वीकृत न मानें। बदलाव या रद्द करने की गारंटी नहीं है। सहायता संपर्क अभी सेट करना बाकी है।'],
        ['दुरुपयोग', 'वेबसाइट में बाधा न डालें, झूठी या अनधिकृत जानकारी न दें, दूसरे खरीदार का डेटा पाने की कोशिश न करें और सेवा का अवैध उपयोग न करें।'],
      ] },
      privacy: { title: 'गोपनीयता नीति', intro: 'यह मसौदा मौजूदा ऐप कोड में दिखने वाले डेटा प्रवाह बताता है। प्रकाशित करने से पहले Glacier Farm Private Limited को लाइव सेटिंग, डेटा रखने की अवधि और सेवा प्रदाताओं की पुष्टि करनी होगी।', sections: [
        ['इस्तेमाल की जाने वाली जानकारी', 'खाता बनाने में अभी ईमेल, पासवर्ड और प्रोफ़ाइल में पूरा नाम इस्तेमाल होते हैं। डिलीवरी पते में प्राप्तकर्ता का नाम, फ़ोन, पता और डिफ़ॉल्ट पते की पसंद ली जाती है। ऑर्डर में चुना पता, सामान, मात्रा, कीमत, भुगतान तरीका और स्थिति सेव होते हैं। लॉग इन खरीदार उत्पाद अनुरोध भी भेज सकते हैं, जो सेव होते हैं।'],
        ['फ़ोन और संदेश', 'फ़ोन OTP और SMS फ़ंक्शन का कोड मौजूद है, जिसमें 2Factor सेवा का उपयोग है, लेकिन मौजूदा लॉग इन स्क्रीन ईमेल/पासवर्ड चुनती है। इस जानकारी पर निर्भर होने से पहले लाइव प्रोजेक्ट में फ़ोन सत्यापन और SMS सेवा सक्रिय है या नहीं, पुष्टि करें।'],
        ['डेटा का उपयोग और साझा करना', 'ब्राउज़र प्रमाणित होने और ऐप डेटा के लिए सेट किए गए Supabase प्रोजेक्ट से जुड़ता है। डेटा का उपयोग खाते, कैटलॉग, ऑर्डर, पते और उत्पाद अनुरोध जैसी सुविधाओं के लिए होता है। कोड से प्रोजेक्ट क्षेत्र, सभी सेवा प्रदाताओं या डेटा रखने की शर्तों की पुष्टि नहीं होती; कंपनी को ये विवरण जाँचने होंगे। उत्पाद चित्र Supabase Storage में रखे जाते हैं।'],
        ['ब्राउज़र स्टोरेज, फ़ॉन्ट और एनालिटिक्स', 'Supabase authentication ब्राउज़र में खरीदार का session बनाए रखने के लिए सेट है। चुनी भाषा local storage में और चेकआउट retry/idempotency जानकारी session storage में रहती है। stylesheet Google Fonts से फ़ॉन्ट माँगती है, इसलिए ब्राउज़र फ़ॉन्ट पाने के लिए Google से संपर्क करता है। देखे गए फ्रंटएंड कोड में बाहरी analytics सेवा नहीं मिली; प्रकाशित साइट और hosting की पुष्टि करें।'],
        ['सुरक्षा और डेटा रखने की अवधि', 'खरीदार डेटा की पहुँच Supabase authentication, database permissions और row-level security पर निर्भर करती है। ब्राउज़र में publishable key है, service-role key नहीं। यह समीक्षा सभी लाइव नीतियों, encryption व्यवस्था, सुरक्षा नियंत्रण, retention schedule या कानूनी अनुपालन की पुष्टि नहीं करती।'],
        ['आपके विकल्प और गोपनीयता अनुरोध', 'ऐप में सेव पते सँभालने के विकल्प हैं, पर खाता हटाने या गोपनीयता अनुरोध का workflow नहीं मिला। संपर्क फ़ॉर्म संदेश नहीं भेजता या सेव नहीं करता। WhatsApp प्राप्तकर्ता लिंक खोलने पर तैयार संदेश WhatsApp के साथ साझा होता है; WhatsApp में भेजें दबाने तक प्राप्तकर्ता को संदेश नहीं जाता। प्रकाशित करने से पहले निगरानी वाला privacy संपर्क और डेटा रखने/हटाने की प्रक्रिया तय करें।'],
      ] },
      refund: { title: 'रिफंड नीति', intro: 'व्यवसाय-मालिक की स्वीकृति के लिए मसौदा। प्रकाशित करने से पहले ताज़ी उपज की गुणवत्ता और भुगतान प्रक्रिया को वास्तविक कामकाज से मिलाना होगा।', sections: [
        ['गुणवत्ता, गायब सामान और मात्रा का अंतर', 'यदि उपज खराब हो, सामान गायब हो या मात्रा ऑर्डर से अलग हो, तो ऑर्डर विवरण रखें और प्रभावित सामान व मात्रा नोट करें। समीक्षा में तस्वीर मदद कर सकती है, पर यह फ़ॉर्म जुड़ा नहीं है, इसलिए यहाँ तस्वीर न भेजें।'],
        ['समीक्षा और परिणाम', 'शिकायत की समीक्षा सेव ऑर्डर और उपलब्ध डिलीवरी जानकारी के आधार पर होनी चाहिए। इस मसौदे में रिफंड, बदलकर सामान या अन्य समायोजन की गारंटी नहीं है; पात्रता, सबूत और स्वीकृति की ज़िम्मेदारी व्यवसाय को तय करनी होगी।'],
        ['भुगतान प्रक्रिया', 'ऐप चुना भुगतान तरीका और ऑर्डर की भुगतान स्थिति सेव करता है। रिफंड की समय-सीमा या payment provider की प्रक्रिया की गारंटी यहाँ नहीं है। व्यवसाय को जानकारी स्वीकृत कर काम करने वाला सहायता संपर्क सेट करना होगा।'],
        ['समस्या बताना', 'संपर्क फ़ॉर्म संदेश नहीं भेजता या सेव नहीं करता। यह WhatsApp संदेश तैयार कर सकता है, जिसे आप जाँचकर स्वयं भेजते हैं। खरीदारों को इस पर निर्भर कराने से पहले रिपोर्ट प्रक्रिया स्वीकृत करें।'],
      ] },
      delivery: { title: 'डिलीवरी नीति', intro: 'व्यवसाय-मालिक की स्वीकृति के लिए मसौदा। वेबसाइट आगरा के लिए प्रस्तुत है; वास्तविक सेवा उपलब्धता पता और मौजूदा संचालन पर निर्भर करेगी।', sections: [
        ['उपलब्धता और ऑर्डर स्वीकृति', 'कैटलॉग उपलब्धता बदल सकती है। चेकआउट में खरीदार उपलब्ध पता और दिखाया गया डिलीवरी विकल्प (अभी “सुबह” या “बाद में”) चुनते हैं। ऑर्डर की स्थिति देखने के लिए “मेरे ऑर्डर” देखें; भेजे गए ऑर्डर को अपने-आप स्वीकृत न मानें।'],
        ['क्षेत्र और शुल्क', 'व्यवसाय द्वारा सेवा-योग्य बताए गए क्षेत्र से बाहर डिलीवरी न मानें। डिलीवरी और हैंडलिंग शुल्क ऑर्डर सेटिंग से तय होकर सारांश में दिखते हैं; यह नीति कोई राशि या आगरा से आगे का कवरेज वादा नहीं करती।'],
        ['सामान प्राप्त करना', 'चुने समय में दिए गए पते पर प्राप्तकर्ता उपलब्ध रखें। सामान लेते समय वस्तुएँ और मात्रा जाँचें; अंतर होने पर ऑर्डर विवरण रखें।'],
        ['देरी और अंतर', 'चुना गया समय सटीक डिलीवरी समय की गारंटी नहीं है। देरी हो सकती है; खरीदारों को सूचना देने और देरी बताने का तरीका व्यवसाय को तय करना होगा। संपर्क फ़ॉर्म WhatsApp संदेश तैयार करता है, पर उसे नहीं भेजता या सेव करता; खरीदार को WhatsApp में स्वयं भेजना होगा।'],
      ] },
    },
  },
}

function ContentPage({ eyebrow, title, intro, children }) {
  return <section className="page-section information-page"><div className="content-width information-content"><header className="information-heading"><p className="section-kicker">{eyebrow}</p><h1>{title}</h1><p className="information-intro">{intro}</p></header>{children}</div></section>
}

function DraftNotice({ children }) {
  return <p className="information-notice" role="note"><strong>{children}</strong></p>
}

function ContactIcon({ kind }) {
  if (kind === 'whatsapp') {
    return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.2 11.7a8.2 8.2 0 0 1-12.1 7.2L3 20l1.2-4.9a8.2 8.2 0 1 1 16-3.4Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><path d="M8.3 8.1c.2-.4.4-.4.7-.4h.5c.2 0 .4.1.5.4l.7 1.7c.1.2.1.4-.1.6l-.6.7c-.2.2-.2.4 0 .6.5.8 1.2 1.5 2 2 .2.1.4.1.6-.1l.7-.8c.2-.2.4-.2.7-.1l1.6.8c.3.1.4.3.4.5 0 .3-.2 1.1-.7 1.4-.5.4-1.1.6-1.8.4-1-.3-2.2-.8-3.4-1.9-1-.9-1.7-2.1-2-2.9-.3-.8 0-1.7.3-2.1Z" fill="currentColor" /></svg>
  }

  return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8 8.9a16 16 0 0 0 6 6l1.2-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.8 2.1Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function PolicyDocument({ language, policyKey }) {
  const text = pageCopy[language].legal[policyKey]
  return <ContentPage eyebrow="Navira · Glacier Farm Private Limited" title={text.title} intro={text.intro}>
    <DraftNotice>{pageCopy[language].draftLabel}</DraftNotice>
    <article className="policy-document">{text.sections.map(([heading, paragraph]) => <section className="policy-section" key={heading}><h2>{heading}</h2><p>{paragraph}</p></section>)}</article>
  </ContentPage>
}

export function HelpContactPage({ language = 'en' }) {
  const text = pageCopy[language].help
  const [values, setValues] = useState({ name: '', phone: '', email: '', topic: '', message: '' })
  const [error, setError] = useState('')
  const [preparedWhatsAppMessage, setPreparedWhatsAppMessage] = useState('')

  const update = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }))
    setPreparedWhatsAppMessage('')
    setError('')
  }

  const submit = (event) => {
    event.preventDefault()
    if (!event.currentTarget.reportValidity()) return
    if (!values.phone.trim() && !values.email.trim()) {
      setError(text.contactRequired)
      return
    }
    if (values.phone.trim() && !normalizeIndianPhone(values.phone)) {
      setError(language === 'hi' ? 'सही भारतीय मोबाइल नंबर भरें।' : 'Enter a valid Indian mobile number.')
      return
    }
    setError('')
    setPreparedWhatsAppMessage(createContactEnquiryMessage(values))
  }

  const reset = () => {
    setValues({ name: '', phone: '', email: '', topic: '', message: '' })
    setPreparedWhatsAppMessage('')
    setError('')
  }

  return <ContentPage eyebrow={text.eyebrow} title={text.title} intro={text.intro}>
    <DraftNotice>{text.supportNotice}</DraftNotice>
    <section className="contact-options" aria-labelledby="contact-options-title">
      <header className="contact-options-heading">
        <div>
          <h2 id="contact-options-title">{text.contactTitle}</h2>
          <p>{text.contactIntro}</p>
        </div>
      </header>
      <h3 className="contact-call-heading">{text.callUs}</h3>
      <div className="contact-options-grid">
        {NAVIRA_CONTACTS.map((contact) => <article className="contact-option" key={contact.telephone}>
          <div className="contact-option-details">
            <span className="contact-option-icon"><ContactIcon kind="phone" /></span>
            <a className="contact-phone" href={contact.telephone} aria-label={`${text.callUs} ${contact.display}`}>{contact.display}</a>
          </div>
          <a className="contact-whatsapp" href={createWhatsAppUrl(contact, '')} target="_blank" rel="noopener noreferrer" aria-label={`${text.whatsapp}: ${contact.display}`}>
            <ContactIcon kind="whatsapp" />
            <span>{text.whatsapp}</span>
          </a>
        </article>)}
      </div>
    </section>
    <div className="information-form-layout">
      <form className="information-form" onSubmit={submit} onReset={reset} noValidate>
        <h2>{text.formTitle}</h2>
        <label>{text.name}<input name="name" autoComplete="name" value={values.name} onChange={update('name')} required /></label>
        <div className="information-field-grid">
          <label>{text.phone}<input name="phone" type="tel" autoComplete="tel" value={values.phone} onChange={update('phone')} /></label>
          <label>{text.email}<input name="email" type="email" autoComplete="email" value={values.email} onChange={update('email')} /></label>
        </div>
        <label>{text.topic}<select name="topic" value={values.topic} onChange={update('topic')} required><option value="">{text.topicPlaceholder}</option>{text.topics.map((topic) => <option key={topic}>{topic}</option>)}</select></label>
        <label>{text.message}<textarea name="message" rows="5" maxLength="1500" value={values.message} onChange={update('message')} required /></label>
        {error && <p className="information-form-message error" role="alert">{error}</p>}
        <div className="information-form-actions">
          <button className="primary-button" type="submit">{text.submit}</button>
          <button className="text-button" type="reset">{text.resetForm}</button>
        </div>
        <WhatsAppSubmissionLinks
          message={preparedWhatsAppMessage}
          readyText={text.messageReady}
          sendLabel={text.sendToRecipient}
          manualSendNote={text.manualSendNote}
        />
      </form>
      <aside className="information-aside"><h2>{text.faqTitle}</h2>{text.faqs.map(([question, answer]) => <details className="information-faq" key={question}><summary>{question}</summary><p>{answer}</p></details>)}</aside>
    </div>
  </ContentPage>
}

export function SupplierRegistrationPage({ language = 'en' }) {
  const text = pageCopy[language].supplier
  const [values, setValues] = useState({ supplierName: '', contact: '', phone: '', email: '', type: '', location: '', description: '' })
  const [categories, setCategories] = useState([])
  const [error, setError] = useState('')
  const [preparedWhatsAppMessage, setPreparedWhatsAppMessage] = useState('')
  const update = (field) => (event) => {
    setValues((current) => ({ ...current, [field]: event.target.value }))
    setPreparedWhatsAppMessage('')
    setError('')
  }
  const toggleCategory = (category) => (event) => {
    setCategories((current) => event.target.checked
      ? [...current, category]
      : current.filter((value) => value !== category))
    setPreparedWhatsAppMessage('')
    setError('')
  }
  const submit = (event) => {
    event.preventDefault()
    if (!event.currentTarget.reportValidity()) return
    if (!normalizeIndianPhone(values.phone)) {
      setError(language === 'hi' ? 'सही भारतीय मोबाइल नंबर भरें।' : 'Enter a valid Indian mobile number.')
      return
    }
    if (!categories.length) {
      setError(text.categoryRequired)
      return
    }
    setError('')
    setPreparedWhatsAppMessage(createSupplierRegistrationMessage(values, categories))
  }

  const reset = () => {
    setValues({ supplierName: '', contact: '', phone: '', email: '', type: '', location: '', description: '' })
    setCategories([])
    setPreparedWhatsAppMessage('')
    setError('')
  }

  return <ContentPage eyebrow={text.eyebrow} title={text.title} intro={text.intro}>
    <DraftNotice>{text.reviewNote}</DraftNotice>
    <form className="information-form supplier-form" onSubmit={submit} onReset={reset} noValidate>
      <div className="information-field-grid">
        <label>{text.name}<input name="supplier-name" autoComplete="organization" maxLength="160" value={values.supplierName} onChange={update('supplierName')} required /></label>
        <label>{text.contact}<input name="contact-person" autoComplete="name" maxLength="120" value={values.contact} onChange={update('contact')} required /></label>
        <label>{text.phone}<input name="phone" type="tel" autoComplete="tel" maxLength="30" value={values.phone} onChange={update('phone')} required /></label>
        <label>{text.email}<input name="email" type="email" autoComplete="email" maxLength="254" value={values.email} onChange={update('email')} /></label>
        <label>{text.type}<select name="supplier-type" value={values.type} onChange={update('type')} required><option value="">{text.chooseType}</option>{text.types.map((type) => <option key={type}>{type}</option>)}</select></label>
        <label>{text.location}<input name="location" autoComplete="address-level2" maxLength="180" value={values.location} onChange={update('location')} required /></label>
      </div>
      <fieldset className="information-categories">
        <legend>{text.categories}</legend><p>{text.categoryHint}</p>
        <div className="information-checkbox-grid">{text.categoryValues.map((category) => <label className="information-checkbox" key={category}><input type="checkbox" name="produce-category" value={category} checked={categories.includes(category)} onChange={toggleCategory(category)} />{category}</label>)}</div>
      </fieldset>
      <label>{text.description}<textarea name="description" rows="4" maxLength="700" value={values.description} onChange={update('description')} required /><span className="information-hint">{text.descriptionHint}</span></label>
      {error && <p className="information-form-message error" role="alert">{error}</p>}
      <div className="information-form-actions">
        <button className="primary-button" type="submit">{text.submit}</button>
        <button className="text-button" type="reset">{text.resetForm}</button>
      </div>
      <WhatsAppSubmissionLinks
        message={preparedWhatsAppMessage}
        readyText={text.messageReady}
        sendLabel={text.sendToRecipient}
        manualSendNote={text.manualSendNote}
      />
    </form>
  </ContentPage>
}

function WhatsAppSubmissionLinks({ message, readyText, sendLabel, manualSendNote }) {
  if (!message) return null

  return <section className="whatsapp-submission" aria-label={readyText}>
    <p className="information-form-message" role="status">{readyText}</p>
    <div className="whatsapp-recipient-links">
      {NAVIRA_CONTACTS.map((contact) => <a
        className="contact-whatsapp whatsapp-submit-link"
        href={createWhatsAppUrl(contact, message)}
        key={contact.whatsappNumber}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${sendLabel} ${contact.display}`}
      >
        <ContactIcon kind="whatsapp" />
        <span>{sendLabel} {contact.display}</span>
      </a>)}
    </div>
    <p className="information-hint">{manualSendNote}</p>
  </section>
}

export function TermsPage({ language = 'en' }) {
  return <PolicyDocument language={language} policyKey="terms" />
}

export function PrivacyPage({ language = 'en' }) {
  return <PolicyDocument language={language} policyKey="privacy" />
}

export function RefundPage({ language = 'en' }) {
  return <PolicyDocument language={language} policyKey="refund" />
}

export function DeliveryPage({ language = 'en' }) {
  return <PolicyDocument language={language} policyKey="delivery" />
}
