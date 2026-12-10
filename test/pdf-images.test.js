// @vitest-environment jsdom
import {expect, test, vi} from 'vitest';
import {collectMaterial} from '../src/materials.js';
import {localQuestions} from '../src/generate.js';

const {getDocument, createWorker} = vi.hoisted(() => ({getDocument:vi.fn(), createWorker:vi.fn()}));
vi.mock('pdfjs-dist', () => ({getDocument, GlobalWorkerOptions:{}, OPS:{paintImageXObject:85, showText:44}}));
vi.mock('tesseract.js', () => ({createWorker, PSM:{AUTO:'3'}}));

test('mixed PDF pages contribute image facts and native text with the original page citation', async () => {
  const heading = 'Introduction to the water cycle';
  const fact = 'Evaporation converts liquid water into atmospheric vapor.';
  const paragraphs = [
    {lines:[{text:heading, confidence:96}]},
    {lines:[{text:'Evaporation converts liquid water',confidence:95},{text:'into atmospheric vapor.',confidence:90}]},
    {lines:[{text:'Il _||..', confidence:18}]}
  ];
  const worker = {
    setParameters:vi.fn(), recognize:vi.fn().mockResolvedValue({data:{blocks:[{paragraphs}]}}), terminate:vi.fn()
  };
  createWorker.mockResolvedValue(worker);
  const page = {
    getTextContent:async () => ({items:[{str:heading}]}),
    getOperatorList:async () => ({fnArray:[44,85]}),
    getViewport:({scale}) => ({width:960*scale,height:540*scale}),
    render:vi.fn(() => ({promise:Promise.resolve()})),
    cleanup:vi.fn()
  };
  const plain = {...page, getOperatorList:async () => ({fnArray:[44]}), render:vi.fn()};
  const doc = {numPages:2,getPage:async n => n===1 ? plain : page};
  getDocument.mockReturnValue({promise:Promise.resolve(doc),destroy:vi.fn()});
  const file = {name:'Notes.pdf',size:200,arrayBuffer:async () => new ArrayBuffer(200)};
  const sections = await collectMaterial('',[file]);
  expect(plain.render).not.toHaveBeenCalled();
  expect(worker.recognize).toHaveBeenCalledTimes(1);
  const filter = page.render.mock.calls[0][0].operationsFilter;
  expect(filter(0,{fnArray:[44,85]})).toBe(false);
  expect(filter(1,{fnArray:[44,85]})).toBe(true);
  expect(sections[1]).toEqual({source:'Notes.pdf · Page 2',text:heading+'\n'+fact});
  expect(localQuestions(sections,1,[2])[0]).toMatchObject({quote:fact,sources:['Notes.pdf · Page 2']});
  expect(worker.terminate).toHaveBeenCalledOnce();
});
