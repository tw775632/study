import { config } from './cofig.js';

function createBaseCard(front,back,tags){
    const now = Date.now();
    const base = {
        id:crypto.randomUUID(),
        front:front||"",
        back:back||"",
        tags:tags||"",
        createTime:now,
        nextReviewTime:now,
    }
    return base;
}
export function createKnowledgeCard({front,back,tags}){
    const base = createBaseCard(front,back,tags);
    return {
        ...base,
        type:"knowledge",
        interval:config["陌生"],
        memoryLevel:"陌生",
    };
}
export function createQuestionCard({front,back,refCardId,tags}={}){
       const base = createBaseCard(front,back,tags);
    return {
        ...base,
        type:"question",
        refCardId:refCardId||null,
        correctCount:0,
        incorrectCount:1,
        totalCount:1,
    };
}
