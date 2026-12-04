import heroMiningImg from '../assets/images/hero_mining_fleet_1795789583479.jpg';
import hitachiEx1200Img from '../assets/images/equip_hitachi_ex1200_1795789583920.jpg';
import cat793Img from '../assets/images/equip_cat_793_1795789584327.jpg';
import hydraulicCutawayImg from '../assets/images/equip_hydraulic_cutaway_1795789584685.jpg';
import komatsuPc4000Img from '../assets/images/equip_komatsu_pc4000_1795789585507.jpg';
import {
  EquipmentModel,
  TechnicalCategory,
  TrainingContent,
} from '../types/mining';

export const HERO_MINING_IMAGE = heroMiningImg;
export const IMG_HITACHI_EX1200 = hitachiEx1200Img;
export const IMG_CAT_793 = cat793Img;
export const IMG_HYDRAULIC_CUTAWAY = hydraulicCutawayImg;
export const IMG_KOMATSU_PC4000 = komatsuPc4000Img;

export const INITIAL_CATEGORIES: TechnicalCategory[] = [
  {
    id: 'cat-manuais',
    name: 'Manuais Técnicos',
    description: 'Manuais do operador, princípios operacionais, falhas, montagem e manutenção.',
    iconKey: 'book',
    order: 1,
  },
  {
    id: 'cat-hidraulica',
    name: 'Hidráulica',
    description: 'Circuitos, bombas axiais, comandos principais, válvulas e atuadores.',
    iconKey: 'droplets',
    order: 2,
  },
  {
    id: 'cat-eletrica',
    name: 'Elétrica e Eletrônica',
    description: 'Chicotes, sensores, controladores, módulos ECM e barramentos CAN.',
    iconKey: 'zap',
    order: 3,
  },
  {
    id: 'cat-motores',
    name: 'Motores e Powertrain',
    description: 'Motores diesel, transmissão, comandos finais, eixos e arrefecimento.',
    iconKey: 'cog',
    order: 4,
  },
  {
    id: 'cat-diagnostico',
    name: 'Diagnóstico e Falhas',
    description: 'Códigos de falha, testes de pressão, fluxogramas e análise de causa raiz.',
    iconKey: 'activity',
    order: 5,
  },
  {
    id: 'cat-inspecao',
    name: 'Inspeção e Preventiva',
    description: 'Checklists de turno, planos de manutenção preventiva e lubrificação.',
    iconKey: 'clipboard',
    order: 6,
  },
  {
    id: 'cat-videos',
    name: 'Vídeos Técnicos',
    description: 'Procedimentos passo a passo em vídeo e treinamentos operacionais.',
    iconKey: 'video',
    order: 7,
  },
  {
    id: 'cat-seguranca',
    name: 'Segurança e Bloqueio',
    description: 'Procedimentos LOTO, alívio de pressão residual e segurança em mina.',
    iconKey: 'shield',
    order: 8,
  },
];

export const INITIAL_EQUIPMENT: EquipmentModel[] = [
  {
    id: 'eq-hitachi-ex2600-7',
    manufacturer: 'HITACHI',
    model: 'EX2600-7',
    category: 'Escavadeira Hidráulica de Mineração',
    model3DType: 'excavator',
    image: hitachiEx1200Img,
    operatingWeight: '257.000 kg',
    enginePower: '1.119 kW (1.500 HP)',
    bucketOrPayload: '15,0 – 17,0 m³',
    hydraulicPressure: '31,4 MPa',
    description:
      'Escavadeira hidráulica de grande porte para carregamento em mineração a céu aberto, equipada com sistema hidráulico otimizado e controle eletrônico.',
    updatedAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'eq-hitachi-ex1200-7',
    manufacturer: 'HITACHI',
    model: 'EX1200-7',
    category: 'Escavadeira Hidráulica',
    model3DType: 'excavator',
    image: hitachiEx1200Img,
    operatingWeight: '117.000 kg',
    enginePower: '567 kW (760 HP)',
    bucketOrPayload: '6,7 m³',
    hydraulicPressure: '31,9 MPa',
    description:
      'Escavadeira hidráulica para operações intensivas de escavação e carregamento, com sistema de regeneração de fluxo e válvulas proporcionais.',
    updatedAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'eq-cat-793f',
    manufacturer: 'CAT',
    model: '793F',
    category: 'Caminhão Fora-de-Estrada',
    model3DType: 'haul_truck',
    image: cat793Img,
    operatingWeight: '386.000 kg (PBV)',
    enginePower: '1.976 kW (2.650 HP)',
    bucketOrPayload: '226,8 t',
    hydraulicPressure: '24,1 MPa',
    description:
      'Caminhão fora-de-estrada de alta capacidade com sistema de basculamento hidráulico, freios resfriados a óleo e direção assistida.',
    updatedAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'eq-komatsu-pc4000',
    manufacturer: 'KOMATSU',
    model: 'PC4000-11',
    category: 'Escavadeira Hidráulica de Grande Porte',
    model3DType: 'excavator',
    image: komatsuPc4000Img,
    operatingWeight: '409.000 kg',
    enginePower: '1.400 kW (1.875 HP)',
    bucketOrPayload: '22,0 m³',
    hydraulicPressure: '31,0 MPa',
    description:
      'Escavadeira de mineração classe 400 toneladas para alta produção em bancos de lavra e carregamento de frotas ultra-class.',
    updatedAt: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'eq-lion-hyd350',
    manufacturer: 'LION',
    model: 'HYD-350',
    category: 'Unidade Hidráulica Didática',
    model3DType: 'hydraulic_unit',
    image: hydraulicCutawayImg,
    operatingWeight: '1.450 kg',
    enginePower: '75 kW Elétrico',
    bucketOrPayload: '350 bar máx.',
    hydraulicPressure: '35,0 MPa',
    description:
      'Bancada e unidade hidráulica de treinamento para testes de bombas axiais, blocos direcionais, válvulas de alívio e cilindros.',
    updatedAt: '2026-01-15T10:00:00.000Z',
  },
];

export const INITIAL_STARTER_CONTENTS: TrainingContent[] = [];
