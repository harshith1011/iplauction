import { CURRENT_IPL_PRICES_CR } from './currentPrices.js';

const SETS = [
  { code: 'M1', category: null, players: `Virat Kohli|RCB
Jasprit Bumrah|MI
Pat Cummins|SRH
Rashid Khan|GT
Hardik Pandya|MI
Rohit Sharma|MI` },
  { code: 'M2', category: null, players: `Rishabh Pant|LSG
Shreyas Iyer|PBKS
Heinrich Klaasen|SRH
Suryakumar Yadav|MI
Jos Buttler|GT
KL Rahul|DC` },
  { code: 'BA1', category: 'Batter', players: `Ruturaj Gaikwad|CSK
Yashasvi Jaiswal|RR
Shubman Gill|GT
Travis Head|SRH
Sai Sudharsan|GT
Tilak Varma|MI
David Miller|DC
Prithvi Shaw|DC
Sarfaraz Khan|CSK` },
  { code: 'AL1', category: 'All-rounder', players: `Cameron Green|KKR
Axar Patel|DC
Abhishek Sharma|SRH
Ravindra Jadeja|RR
Liam Livingstone|SRH
Shivam Dube|CSK
Sunil Narine|KKR
Venkatesh Iyer|RCB
Rachin Ravindra|KKR
Wanindu Hasaranga|LSG` },
  { code: 'WK1', category: 'Wicketkeeper', players: `Sanju Samson|CSK
Phil Salt|RCB
Ishan Kishan|SRH
Tristan Stubbs|DC
MS Dhoni|CSK
Ben Duckett|DC
Finn Allen|KKR
Quinton de Kock|MI` },
  { code: 'FA1', category: 'Bowler', players: `Arshdeep Singh|PBKS
Matheesha Pathirana|KKR
Jofra Archer|RR
Josh Hazlewood|RCB
Trent Boult|MI
Mohammed Siraj|GT
Mitchell Starc|DC
Bhuvneshwar Kumar|RCB
Kagiso Rabada|GT
Anrich Nortje|LSG
Jacob Duffy|RCB
Matt Henry|CSK
Akash Deep|KKR
Shivam Mavi|SRH` },
  { code: 'SP1', category: 'Bowler', players: `Yuzvendra Chahal|PBKS
Kuldeep Yadav|DC
Varun Chakaravarthy|KKR
Noor Ahmad|CSK
Ravi Bishnoi|RR
Rahul Chahar|CSK
Akeal Hosein|CSK` },
  { code: 'BA2', category: 'Batter', players: `Rinku Singh|KKR
Rajat Patidar|RCB
Shimron Hetmyer|RR
Nitish Rana|DC
Pathum Nissanka|DC
Tim David|RCB
Sherfane Rutherford|MI
Dewald Brevis|CSK
Devdutt Padikkal|RCB
Ajinkya Rahane|KKR
Rovman Powell|KKR
Manish Pandey|KKR
Rahul Tripathi|KKR
Karun Nair|DC` },
  { code: 'AL2', category: 'All-rounder', players: `Riyan Parag|RR
Marcus Stoinis|PBKS
Jason Holder|GT
Marco Jansen|PBKS
Nitish Kumar Reddy|SRH
Krunal Pandya|RCB
Ben Dwarshuis|PBKS
Ramandeep Singh|KKR
Washington Sundar|GT
Cooper Connolly|PBKS
Jack Edwards|SRH
Mitchell Owen|PBKS
Jacob Bethell|RCB
Azmatullah Omarzai|PBKS
Glenn Phillips|GT
Shardul Thakur|MI
Jamie Overton|CSK
Matthew Short|CSK
Romario Shepherd|RCB
Kamindu Mendis|SRH
Zak Foulkes|CSK` },
  { code: 'WK2', category: 'Wicketkeeper', players: `Dhruv Jurel|RR
Jitesh Sharma|RCB
Josh Inglis|LSG
Ryan Rickelton|MI
Tom Banton|GT
Tim Seifert|KKR
Donovan Ferreira|RR
Jordan Cox|RCB
Matthew Breetzke|LSG` },
  { code: 'FA2', category: 'Bowler', players: `T. Natarajan|DC
Avesh Khan|LSG
Prasidh Krishna|GT
Mustafizur Rahman|KKR
Harshal Patel|SRH
Mukesh Kumar|DC
Tushar Deshpande|RR
Khaleel Ahmed|CSK
Harshit Rana|KKR
Sandeep Sharma|RR
Nandre Burger|RR
Adam Milne|RR
Kyle Jamieson|DC
Lockie Ferguson|PBKS
Lungi Ngidi|DC
Nathan Ellis|CSK
Nuwan Thushara|RCB
Kwena Maphaka|RR
Eshan Malinga|SRH
Brydon Carse|SRH
Jaydev Unadkat|SRH
Xavier Bartlett|PBKS
Dushmantha Chameera|DC
Ishant Sharma|GT
Kuldeep Sen|RR
Luke Wood|GT
Umran Malik|KKR` },
  { code: 'SP2', category: 'Bowler', players: `Sai Kishore|GT
Jayant Yadav|GT
Mayank Markande|MI` },
  { code: 'UBA1', category: 'Batter', players: `Shashank Singh|PBKS
Abdul Samad|LSG
Nehal Wadhera|PBKS
Shahrukh Khan|GT
Ashutosh Sharma|DC
Priyansh Arya|PBKS
Angkrish Raghuvanshi|KKR
Vaibhav Sooryavanshi|RR
Sameer Rizvi|DC
Aniket Verma|SRH
Ayush Mhatre|CSK` },
  { code: 'UAL1', category: 'All-rounder', players: `Prashant Veer|CSK
Auqib Nabi|DC
Mangesh Yadav|RCB
Rahul Tewatia|GT
Anshul Kamboj|CSK
Shivang Kumar|SRH` },
  { code: 'UWK1', category: 'Wicketkeeper', players: `Kartik Sharma|CSK
Abishek Porel|DC
Prabhsimran Singh|PBKS
Tejasvi Dahiya|KKR
Mukul Choudhary|LSG
Urvil Patel|CSK` },
  { code: 'UFA1', category: 'Bowler', players: `Rasikh Salam|RCB
Yash Dayal|RCB
Gurjapneet Singh|CSK
Vaibhav Arora|KKR
Vyshak Vijaykumar|PBKS
Yash Thakur|PBKS
Naman Tiwari|LSG
Ashok Sharma|GT
Sushant Mishra|RR
Kartik Tyagi|KKR` },
  { code: 'USP1', category: 'Bowler', players: `Suyash Sharma|RCB
Harpreet Brar|PBKS
Yash Raj Punja|RR
Manimaran Siddharth|LSG
Vipraj Nigam|DC
Manav Suthar|GT
Prashant Solanki|KKR
Shreyas Gopal|CSK
Vicky Ostwal|RCB
Vignesh Puthur|RR` },
  { code: 'UBA2', category: 'Batter', players: `Akshat Raghuwanshi|LSG
Shubham Dubey|RR
Aman Rao Perala|RR
Danish Malewar|MI
Harnoor Singh|PBKS
Himmat Singh|LSG
Pyla Avinash|PBKS
R. Smaran|SRH
Sahil Parakh|DC
Sarthak Ranjan|KKR
Vihaan Malhotra|RCB` },
  { code: 'UAL2', category: 'All-rounder', players: `Salil Arora|SRH
Arshad Khan|GT
Ravi Singh|RR
Swapnil Singh|RCB
Aman Khan|CSK
Anukul Roy|KKR
Madhav Tiwari|DC
Ajay Mandal|DC
Arjun Tendulkar|LSG
Arshin Kulkarni|LSG
Atharva Ankolekar|MI
Daksh Kamra|KKR
Harsh Dubey|SRH
Kanishk Chouhan|RCB
Mayank Rawat|MI
Musheer Khan|PBKS
Ramakrishna Ghosh|CSK
Suryansh Shedge|PBKS` },
  { code: 'UWK2', category: 'Wicketkeeper', players: `Vishnu Vinod|PBKS
Kumar Kushagra|GT
Anuj Rawat|GT` },
  { code: 'UFA2', category: 'Bowler', players: `Gurnoor Brar|GT
Yudhvir Singh|RR
Abhinandan Singh|RCB
Brijesh Sharma|RR
Mohd Izhar|MI
Mukesh Choudhary|CSK
Onkar Tarmale|SRH
Praful Hinge|SRH
Prithviraj Yarra|GT
Sakib Hussain|SRH` },
  { code: 'USP2', category: 'Bowler', players: `Zeeshan Ansari|SRH
Amit Kumar|SRH
Krains Fuletra|SRH
Pravin Dubey|PBKS
Tripurana Vijay|DC
Vishal Nishad|PBKS` },
];

const MARQUEE_CATEGORIES = {
  'Virat Kohli': 'Batter',
  'Jasprit Bumrah': 'Bowler',
  'Pat Cummins': 'All-rounder',
  'Rashid Khan': 'Bowler',
  'Hardik Pandya': 'All-rounder',
  'Rohit Sharma': 'Batter',
  'Rishabh Pant': 'Wicketkeeper',
  'Shreyas Iyer': 'Batter',
  'Heinrich Klaasen': 'Wicketkeeper',
  'Suryakumar Yadav': 'Batter',
  'Jos Buttler': 'Wicketkeeper',
  'KL Rahul': 'Batter',
};

const OVERSEAS_PLAYERS = new Set(`Pat Cummins
Rashid Khan
Heinrich Klaasen
Jos Buttler
Travis Head
David Miller
Cameron Green
Liam Livingstone
Rachin Ravindra
Wanindu Hasaranga
Phil Salt
Sunil Narine
Tristan Stubbs
Ben Duckett
Finn Allen
Quinton de Kock
Matheesha Pathirana
Jofra Archer
Josh Hazlewood
Trent Boult
Kagiso Rabada
Anrich Nortje
Jacob Duffy
Matt Henry
Akeal Hosein
Noor Ahmad
Shimron Hetmyer
Pathum Nissanka
Tim David
Sherfane Rutherford
Dewald Brevis
Rovman Powell
Marcus Stoinis
Jason Holder
Marco Jansen
Ben Dwarshuis
Cooper Connolly
Jack Edwards
Mitchell Owen
Jacob Bethell
Azmatullah Omarzai
Glenn Phillips
Romario Shepherd
Kamindu Mendis
Zak Foulkes
Josh Inglis
Ryan Rickelton
Tom Banton
Tim Seifert
Donovan Ferreira
Jordan Cox
Matthew Breetzke
Mustafizur Rahman
Adam Milne
Kyle Jamieson
Lockie Ferguson
Nandre Burger
Lungi Ngidi
Nathan Ellis
Nuwan Thushara
Kwena Maphaka
Eshan Malinga
Brydon Carse
Dushmantha Chameera
Luke Wood
Xavier Bartlett
Matthew Short`.split('\n'));

export const PLAYER_NAME_ALIASES = new Map([
  ['T Natarajan', 'T. Natarajan'],
  ['R Sai Kishore', 'Sai Kishore'],
  ['M Siddharth', 'Manimaran Siddharth'],
  ['Yash Punja', 'Yash Raj Punja'],
  ['Krans Fuletra', 'Krains Fuletra'],
  ['Rasikh Dar', 'Rasikh Salam'],
  ['Smaran Ravichandran', 'R. Smaran'],
  ['Akshat Raghuvanshi', 'Akshat Raghuwanshi'],
]);

export const canonicalPlayerName = name => PLAYER_NAME_ALIASES.get(name) ?? name;

export const AUCTION_PLAYERS = SETS.flatMap((set, setIndex) => {
  const names = set.players.split('\n').map(line => line.split('|'));
  return names.map(([name, franchiseCode], auctionOrder) => {
    const category = set.category ?? MARQUEE_CATEGORIES[name];
    const currentIplPriceCr = CURRENT_IPL_PRICES_CR.get(name);
    if (!category || currentIplPriceCr === undefined) {
      throw new Error(`Missing category or current IPL price for ${name}`);
    }
    return {
      name,
      franchiseCode,
      origin: OVERSEAS_PLAYERS.has(name) ? 'Overseas' : 'Indian',
      playerType: setIndex < 12 ? 'capped' : 'uncapped',
      category,
      isMarquee: setIndex < 2,
      auctionSet: setIndex + 1,
      auctionOrder,
      currentIplPriceCr,
    };
  });
});

export const AUCTION_PLAYER_NAMES = AUCTION_PLAYERS.map(player => player.name);

if (new Set(AUCTION_PLAYER_NAMES).size !== AUCTION_PLAYER_NAMES.length) {
  throw new Error('Auction set data contains duplicate player names');
}
