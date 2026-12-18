/**
 * Bilingual Multiple-Choice Assessments (English & French) for Units 1 to 6
 * Tailored to the Kairos Business Success / SME Financial Empowerment curriculum.
 */

const UNIT_QUIZZES = {
  1: {
    en: {
      unitTitle: "Unit 1: Market Research & Idea Validation",
      questions: [
        {
          id: "u1_q1",
          question: "What is the most important first step before launching a new business?",
          options: [
            "Talk to real customers to validate demand",
            "Rent a large office immediately",
            "Print thousands of flyers first",
            "Buy expensive equipment before testing"
          ],
          correctIndex: 0
        },
        {
          id: "u1_q2",
          question: "Why should you test your product or service on a small scale first?",
          options: [
            "To avoid all marketing forever",
            "To learn what customers truly pay for at low risk",
            "To delay launching as long as possible",
            "To copy competitors without changes"
          ],
          correctIndex: 1
        },
        {
          id: "u1_q3",
          question: "Which sign proves an idea has strong market validation?",
          options: [
            "Friends say it sounds nice",
            "You personally like the product",
            "Target customers are willing to pay for it",
            "It has a colorful logo"
          ],
          correctIndex: 2
        }
      ]
    },
    fr: {
      unitTitle: "Unité 1 : Étude de Marché et Validation d'Idée",
      questions: [
        {
          id: "u1_q1",
          question: "Quelle est la première étape essentielle avant de lancer une entreprise ?",
          options: [
            "Parler aux clients réels pour valider la demande",
            "Louer un grand bureau immédiatement",
            "Imprimer des milliers de flyers d'abord",
            "Acheter du matériel coûteux sans tester"
          ],
          correctIndex: 0
        },
        {
          id: "u1_q2",
          question: "Pourquoi tester votre produit ou service à petite échelle au début ?",
          options: [
            "Pour éviter tout marketing",
            "Pour savoir ce que les clients paient à faible risque",
            "Pour retarder le lancement au maximum",
            "Pour copier les concurrents sans réfléchir"
          ],
          correctIndex: 1
        },
        {
          id: "u1_q3",
          question: "Quel signe prouve une vraie validation du marché ?",
          options: [
            "Vos amis trouvent l'idée sympa",
            "Vous aimez personnellement le produit",
            "Les clients cibles acceptent de payer pour l'avoir",
            "Le logo est très joli"
          ],
          correctIndex: 2
        }
      ]
    }
  },
  2: {
    en: {
      unitTitle: "Unit 2: Financial Literacy & Cash Flow",
      questions: [
        {
          id: "u2_q1",
          question: "Why should business money be kept separate from personal money?",
          options: [
            "To hide sales from yourself",
            "To track real business profit and cash flow accurately",
            "To spend business cash on personal shopping",
            "Because banks forbid small businesses"
          ],
          correctIndex: 1
        },
        {
          id: "u2_q2",
          question: "What does positive cash flow mean for your business?",
          options: [
            "More cash is coming in than going out",
            "You have zero expenses at all",
            "You never restock inventory",
            "Customers only buy on long-term credit"
          ],
          correctIndex: 0
        },
        {
          id: "u2_q3",
          question: "Which record helps you spot unnecessary costs every week?",
          options: [
            "Guessing at month-end",
            "A daily income and expense log",
            "Keeping only social media likes",
            "Ignoring small cash purchases"
          ],
          correctIndex: 1
        }
      ]
    },
    fr: {
      unitTitle: "Unité 2 : Gestion Financière et Flux de Trésorerie",
      questions: [
        {
          id: "u2_q1",
          question: "Pourquoi séparer l'argent de l'entreprise de votre argent personnel ?",
          options: [
            "Pour cacher vos ventes",
            "Pour suivre avec précision le bénéfice et la trésorerie",
            "Pour dépenser la caisse en achats personnels",
            "Parce que les banques l'interdisent"
          ],
          correctIndex: 1
        },
        {
          id: "u2_q2",
          question: "Que signifie un flux de trésorerie positif ?",
          options: [
            "Il entre plus d'argent qu'il n'en sort",
            "Vous n'avez aucune dépense",
            "Vous ne renouvelez jamais votre stock",
            "Les clients achètent uniquement à crédit"
          ],
          correctIndex: 0
        },
        {
          id: "u2_q3",
          question: "Quel outil permet de repérer les dépenses inutiles chaque semaine ?",
          options: [
            "Deviner en fin de mois",
            "Un cahier quotidien des entrées et sorties",
            "Compter seulement les likes",
            "Ignorer les petites dépenses"
          ],
          correctIndex: 1
        }
      ]
    }
  },
  3: {
    en: {
      unitTitle: "Unit 3: Customer Acquisition & Sales Strategy",
      questions: [
        {
          id: "u3_q1",
          question: "What makes a sales pitch most persuasive to a customer?",
          options: [
            "Talking nonstop without listening",
            "Showing how your product solves their specific problem",
            "Lowering the price below cost immediately",
            "Listing technical jargon only"
          ],
          correctIndex: 1
        },
        {
          id: "u3_q2",
          question: "Why is following up with interested leads important?",
          options: [
            "Most buyers need reminders before deciding",
            "To annoy people into blocking you",
            "Because first-time messages are always deleted",
            "It is only needed for big corporations"
          ],
          correctIndex: 0
        },
        {
          id: "u3_q3",
          question: "Which is the cheapest source of repeat sales?",
          options: [
            "Constantly chasing strangers only",
            "Satisfied existing customers who trust you",
            "Changing your business name weekly",
            "Stopping customer support after payment"
          ],
          correctIndex: 1
        }
      ]
    },
    fr: {
      unitTitle: "Unité 3 : Stratégie de Vente et Acquisition Client",
      questions: [
        {
          id: "u3_q1",
          question: "Qu'est-ce qui rend un argumentaire de vente le plus convaincant ?",
          options: [
            "Parler sans arrêt sans écouter",
            "Montrer comment votre offre résout le besoin du client",
            "Baisser le prix à perte immédiatement",
            "Utiliser uniquement du jargon technique"
          ],
          correctIndex: 1
        },
        {
          id: "u3_q2",
          question: "Pourquoi est-il important de relancer les prospects intéressés ?",
          options: [
            "La majorité des clients décident après un suivi",
            "Pour ennuyer les contacts",
            "Parce que le premier message disparaît toujours",
            "C'est réservé aux grandes entreprises"
          ],
          correctIndex: 0
        },
        {
          id: "u3_q3",
          question: "Quelle est la source de ventes répétées la moins coûteuse ?",
          options: [
            "Chercher uniquement des inconnus",
            "Des clients existants satisfaits et fidèles",
            "Changer de nom chaque semaine",
            "Arrêter le service après le paiement"
          ],
          correctIndex: 1
        }
      ]
    }
  },
  4: {
    en: {
      unitTitle: "Unit 4: Digital Marketing & WhatsApp Growth",
      questions: [
        {
          id: "u4_q1",
          question: "How can WhatsApp Status help grow your business daily?",
          options: [
            "By posting unclear personal memes only",
            "By showcasing products, testimonials, and clear offers",
            "By turning off all replies",
            "By messaging random strangers 50 times a day"
          ],
          correctIndex: 1
        },
        {
          id: "u4_q2",
          question: "What should every social media or WhatsApp post include?",
          options: [
            "No contact details",
            "A clear Call-To-Action telling customers how to order",
            "Only blurry photos",
            "Five paragraphs with no price or benefit"
          ],
          correctIndex: 1
        },
        {
          id: "u4_q3",
          question: "What builds instant trust with new online buyers?",
          options: [
            "Real customer reviews and prompt replies",
            "Hiding your business address and name",
            "Deleting customer questions",
            "Making unrealistic promises"
          ],
          correctIndex: 0
        }
      ]
    },
    fr: {
      unitTitle: "Unité 4 : Marketing Digital et Croissance WhatsApp",
      questions: [
        {
          id: "u4_q1",
          question: "Comment le Statut WhatsApp aide-t-il à développer vos ventes ?",
          options: [
            "En publiant uniquement des mèmes personnels flous",
            "En montrant vos produits, avis clients et offres claires",
            "En bloquant toutes les réponses",
            "En spammant des inconnus 50 fois par jour"
          ],
          correctIndex: 1
        },
        {
          id: "u4_q2",
          question: "Que doit inclure chaque publication digitale ou WhatsApp ?",
          options: [
            "Aucun moyen de contact",
            "Un appel à l'action clair pour commander facilement",
            "Uniquement des photos floues",
            "Un long texte sans bénéfice ni offre"
          ],
          correctIndex: 1
        },
        {
          id: "u4_q3",
          question: "Qu'est-ce qui crée vite la confiance avec de nouveaux acheteurs en ligne ?",
          options: [
            "Des avis clients réels et des réponses rapides",
            "Cacher votre nom et vos coordonnées",
            "Supprimer les questions des clients",
            "Faire des promesses irréalistes"
          ],
          correctIndex: 0
        }
      ]
    }
  },
  5: {
    en: {
      unitTitle: "Unit 5: Operations & Inventory Management",
      questions: [
        {
          id: "u5_q1",
          question: "What problem happens when you do not track your stock levels?",
          options: [
            "Stockouts on bestsellers or dead money in slow items",
            "Higher automatic profits",
            "Suppliers deliver free stock",
            "Customers never ask for popular items"
          ],
          correctIndex: 0
        },
        {
          id: "u5_q2",
          question: "What does setting a reorder point help you do?",
          options: [
            "Buy twice as much of slow items",
            "Restock key products before running out",
            "Stop tracking supplier prices",
            "Delay customer deliveries"
          ],
          correctIndex: 1
        },
        {
          id: "u5_q3",
          question: "Why standardize daily checklists in your operations?",
          options: [
            "To maintain consistent quality even when busy",
            "To create unnecessary paperwork",
            "To avoid training staff",
            "To slow down order fulfillment"
          ],
          correctIndex: 0
        }
      ]
    },
    fr: {
      unitTitle: "Unité 5 : Gestion des Opérations et des Stocks",
      questions: [
        {
          id: "u5_q1",
          question: "Quel risque survient si vous ne suivez pas vos niveaux de stock ?",
          options: [
            "Ruptures sur les meilleures ventes ou argent bloqué",
            "Bénéfices automatiques plus élevés",
            "Stock gratuit offert par les fournisseurs",
            "Aucune demande sur les produits phares"
          ],
          correctIndex: 0
        },
        {
          id: "u5_q2",
          question: "À quoi sert de définir un seuil de réapprovisionnement ?",
          options: [
            "Acheter deux fois plus de produits lents",
            "Commander à temps avant la rupture de stock",
            "Arrêter de suivre les prix d'achat",
            "Retarder les livraisons clients"
          ],
          correctIndex: 1
        },
        {
          id: "u5_q3",
          question: "Pourquoi utiliser des checklists quotidiennes dans vos opérations ?",
          options: [
            "Garantir une qualité constante même aux heures de pointe",
            "Ajouter de la paperasse inutile",
            "Éviter de former l'équipe",
            "Ralentir la préparation des commandes"
          ],
          correctIndex: 0
        }
      ]
    }
  },
  6: {
    en: {
      unitTitle: "Unit 6: Scaling & Business Growth",
      questions: [
        {
          id: "u6_q1",
          question: "When is a business truly ready to scale?",
          options: [
            "When operations are profitable, repeatable, and documented",
            "Before getting its first paying customer",
            "While losing money on every single sale",
            "Without knowing customer acquisition cost"
          ],
          correctIndex: 0
        },
        {
          id: "u6_q2",
          question: "Why should a founder delegate routine tasks as the business grows?",
          options: [
            "To ignore business performance",
            "To focus time on strategy, partnerships, and growth",
            "To remove all quality standards",
            "To avoid talking to customers"
          ],
          correctIndex: 1
        },
        {
          id: "u6_q3",
          question: "Which financial habit supports sustainable long-term expansion?",
          options: [
            "Spending 100% of revenue immediately",
            "Reinvesting a planned share of profits into growth",
            "Never reviewing profit margins",
            "Taking high-interest debt without a plan"
          ],
          correctIndex: 1
        }
      ]
    },
    fr: {
      unitTitle: "Unité 6 : Stratégies de Croissance et Expansion",
      questions: [
        {
          id: "u6_q1",
          question: "Quand une entreprise est-elle vraiment prête à passer à l'échelle ?",
          options: [
            "Quand le modèle est rentable, répétable et documenté",
            "Avant même le premier client payant",
            "En perdant de l'argent sur chaque vente",
            "Sans connaître le coût d'acquisition client"
          ],
          correctIndex: 0
        },
        {
          id: "u6_q2",
          question: "Pourquoi déléguer les tâches courantes en grandissant ?",
          options: [
            "Pour ignorer les résultats",
            "Pour se consacrer à la stratégie et aux partenariats",
            "Pour supprimer les standards de qualité",
            "Pour ne plus parler aux clients"
          ],
          correctIndex: 1
        },
        {
          id: "u6_q3",
          question: "Quelle habitude financière soutient une expansion durable ?",
          options: [
            "Dépenser 100 % du chiffre d'affaires aussitôt",
            "Réinvestir une part planifiée des bénéfices dans la croissance",
            "Ne jamais vérifier les marges",
            "Prendre des dettes coûteuses sans plan"
          ],
          correctIndex: 1
        }
      ]
    }
  }
};

function getQuizForUnit(unitNumber, lang = "en") {
  const unit = Math.max(1, Math.min(6, Number(unitNumber) || 1));
  const unitData = UNIT_QUIZZES[unit];
  if (!unitData) return null;
  return lang === "fr" ? unitData.fr : unitData.en;
}

module.exports = {
  UNIT_QUIZZES,
  getQuizForUnit
};
